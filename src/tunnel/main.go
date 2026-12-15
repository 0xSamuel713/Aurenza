// SPDX-License-Identifier: MPL-2.0
// Per-browser WireGuard endpoint. Its only control channel is a pair of inherited
// pipes. The loopback listener speaks authenticated SOCKS5 CONNECT, never BIND.
package main

import (
	"bufio"
	"context"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/netip"
	"os"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun/netstack"
)

type config struct {
	Secret, Private, Public, PSK, Endpoint string
	Addresses, DNS, Allowed                []string
	MTU, Keepalive                         int
}
type tunnel struct {
	dev    *device.Device
	stack  *netstack.Net
	peer   *device.Peer
	active atomic.Int32
}

var invalid = errors.New("configuration rejected")

func key(s string) (string, error) {
	b, err := base64.StdEncoding.Strict().DecodeString(s)
	if err != nil || len(b) != 32 || strings.ContainsAny(s, "\r\n") || subtle.ConstantTimeCompare(b, make([]byte, 32)) == 1 {
		return "", invalid
	}
	return hex.EncodeToString(b), nil
}
func parseIPs(items []string) ([]netip.Addr, error) {
	if len(items) == 0 || len(items) > 8 {
		return nil, invalid
	}
	var out []netip.Addr
	for _, item := range items {
		ip, err := netip.ParseAddr(item)
		if err != nil || ip.Zone() != "" || !ip.IsGlobalUnicast() || ip.Is4In6() {
			return nil, invalid
		}
		out = append(out, ip)
	}
	return out, nil
}
func start(c config) (*tunnel, error) {
	private, err := key(c.Private)
	if err != nil {
		return nil, invalid
	}
	public, err := key(c.Public)
	if err != nil {
		return nil, invalid
	}
	ep, err := netip.ParseAddrPort(c.Endpoint)
	if err != nil || ep.Port() == 0 || ep.Addr().Zone() != "" || ep.Addr().IsUnspecified() || ep.Addr().IsMulticast() {
		return nil, invalid
	}
	addresses, err := parseIPs(c.Addresses)
	if err != nil {
		return nil, invalid
	}
	dns, err := parseIPs(c.DNS)
	if err != nil {
		return nil, invalid
	}
	if len(c.Secret) < 32 || len(c.Secret) > 128 || c.MTU < 1280 || c.MTU > 1500 || c.Keepalive < 0 || c.Keepalive > 65535 || len(c.Allowed) == 0 || len(c.Allowed) > 128 {
		return nil, invalid
	}
	var buf strings.Builder
	fmt.Fprintf(&buf, "private_key=%s\npublic_key=%s\nendpoint=%s\npersistent_keepalive_interval=%d\n", private, public, ep, c.Keepalive)
	if c.PSK != "" {
		psk, e := key(c.PSK)
		if e != nil {
			return nil, invalid
		}
		fmt.Fprintf(&buf, "preshared_key=%s\n", psk)
	}
	for _, s := range c.Allowed {
		prefix, e := netip.ParsePrefix(s)
		if e != nil {
			return nil, invalid
		}
		fmt.Fprintf(&buf, "allowed_ip=%s\n", prefix.Masked())
	}
	nic, stack, err := netstack.CreateNetTUN(addresses, dns, c.MTU)
	if err != nil {
		return nil, invalid
	}
	dev := device.NewDevice(nic, conn.NewDefaultBind(), device.NewLogger(device.LogLevelSilent, ""))
	if dev.IpcSet(buf.String()) != nil || dev.Up() != nil {
		dev.Close()
		return nil, invalid
	}
	var pub device.NoisePublicKey
	hex.Decode(pub[:], []byte(public))
	peer := dev.LookupPeer(pub)
	if peer == nil {
		dev.Close()
		return nil, invalid
	}
	return &tunnel{dev: dev, stack: stack, peer: peer}, nil
}
func take(r io.Reader, n int) []byte {
	b := make([]byte, n)
	if _, err := io.ReadFull(r, b); err != nil {
		return nil
	}
	return b
}
func sized(r io.Reader) string {
	n := take(r, 1)
	if n == nil {
		return ""
	}
	return string(take(r, int(n[0])))
}
func authenticate(c net.Conn, secret string) bool {
	h := take(c, 2)
	if h == nil || h[0] != 5 {
		return false
	}
	methods := take(c, int(h[1]))
	if !strings.ContainsRune(string(methods), 2) {
		c.Write([]byte{5, 255})
		return false
	}
	c.Write([]byte{5, 2})
	if string(take(c, 1)) != "\x01" || sized(c) != "serein" || subtle.ConstantTimeCompare([]byte(sized(c)), []byte(secret)) != 1 {
		c.Write([]byte{1, 1})
		return false
	}
	_, err := c.Write([]byte{1, 0})
	return err == nil
}
func target(c net.Conn) string {
	req := take(c, 4)
	if req == nil || req[0] != 5 || req[1] != 1 || req[2] != 0 {
		return ""
	}
	var host string
	switch req[3] {
	case 1, 4:
		n := 4
		if req[3] == 4 {
			n = 16
		}
		ip, ok := netip.AddrFromSlice(take(c, n))
		if !ok {
			return ""
		}
		host = ip.String()
	case 3:
		host = sized(c)
	default:
		return ""
	}
	port := take(c, 2)
	if port == nil || host == "" || strings.ContainsAny(host, "/%\x00\r\n") {
		return ""
	}
	return net.JoinHostPort(host, strconv.Itoa(int(port[0])*256+int(port[1])))
}
func (t *tunnel) serve(c net.Conn, secret string) {
	defer c.Close()
	c.SetDeadline(time.Now().Add(12 * time.Second))
	if !authenticate(c, secret) {
		return
	}
	addr := target(c)
	if addr == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	// Numeric destinations, DNS and TCP all use the same userspace IP stack.
	remote, err := t.stack.DialContext(ctx, "tcp", addr)
	if err != nil {
		c.Write([]byte{5, 4, 0, 1, 0, 0, 0, 0, 0, 0})
		return
	}
	defer remote.Close()
	t.active.Add(1)
	defer t.active.Add(-1)
	c.Write([]byte{5, 0, 0, 1, 0, 0, 0, 0, 0, 0})
	c.SetDeadline(time.Time{})
	go func() { io.Copy(remote, c); remote.Close() }()
	io.Copy(c, remote)
}
func (t *tunnel) report(port int) map[string]int64 {
	result := map[string]int64{"port": int64(port), "active": int64(t.active.Load())}
	v, err := t.dev.IpcGet()
	if err != nil {
		return nil
	}
	for _, line := range strings.Split(v, "\n") {
		k, x, _ := strings.Cut(line, "=")
		switch k {
		case "last_handshake_time_sec", "rx_bytes", "tx_bytes":
			result[k], _ = strconv.ParseInt(x, 10, 64)
		}
	}
	return result
}
func run() error {
	in := bufio.NewScanner(os.Stdin)
	var c config
	if !in.Scan() || json.Unmarshal(in.Bytes(), &c) != nil {
		return invalid
	}
	t, err := start(c)
	if err != nil {
		return err
	}
	defer t.dev.Close()
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	defer listener.Close()
	done := make(chan struct{})
	go func() { in.Scan(); close(done) }()
	slots := make(chan bool, 128)
	go func() {
		for {
			sock, e := listener.Accept()
			if e != nil {
				return
			}
			select {
			case slots <- true:
				go func() { defer func() { <-slots }(); t.serve(sock, c.Secret) }()
			default:
				sock.Close()
			}
		}
	}()
	t.peer.SendHandshakeInitiation(false)
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	out := json.NewEncoder(os.Stdout)
	for {
		stats := t.report(listener.Addr().(*net.TCPAddr).Port)
		if stats == nil || out.Encode(stats) != nil {
			return invalid
		}
		select {
		case <-done:
			return nil
		case now := <-tick.C:
			if now.Unix()-stats["last_handshake_time_sec"] >= 120 && now.Unix()%15 == 0 {
				t.peer.SendHandshakeInitiation(false)
			}
		}
	}
}
func main() {
	if len(os.Args) == 2 && os.Args[1] == "tor" {
		if tor() != nil {
			os.Exit(3)
		}
		return
	}
	if run() != nil {
		os.Exit(2)
	}
}
