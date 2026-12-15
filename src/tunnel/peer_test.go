// SPDX-License-Identifier: MPL-2.0
package main

import (
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"os"
	"strings"
	"testing"
	"time"

	"golang.org/x/net/dns/dnsmessage"
	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun/netstack"
)

func TestRefuse(t *testing.T) {
	if _, err := start(config{}); err == nil {
		t.Fatal("empty config accepted")
	}
	if _, err := parseIPs([]string{"dns.local"}); err == nil {
		t.Fatal("system name accepted")
	}
	if _, err := key("injected\n"); err == nil {
		t.Fatal("invalid key")
	}
	a, b := net.Pipe()
	defer b.Close()
	go func() { defer a.Close(); authenticate(a, "not-shared") }()
	b.SetDeadline(time.Now().Add(time.Second))
	b.Write([]byte{5, 1, 0})
	if string(take(b, 2)) != "\x05\xff" {
		t.Fatal("anonymous client")
	}
}

// This executable is built in the test cache only, never shipped.
func TestPeer(t *testing.T) {
	if os.Getenv("SEREIN_WG_TEST") != "local" {
		t.Skip()
	}
	curve := ecdh.X25519()
	client, _ := curve.GenerateKey(rand.Reader)
	server, _ := curve.GenerateKey(rand.Reader)
	ip := netip.MustParseAddr("10.66.0.1")
	ip6 := netip.MustParseAddr("fd00:66::1")
	nic, s, err := netstack.CreateNetTUN([]netip.Addr{ip, ip6}, nil, 1420)
	if err != nil {
		t.Fatal(err)
	}
	dev := device.NewDevice(nic, conn.NewDefaultBind(), device.NewLogger(device.LogLevelSilent, ""))
	defer dev.Close()
	if dev.IpcSet(fmt.Sprintf("private_key=%x\npublic_key=%x\nallowed_ip=10.66.0.2/32\nallowed_ip=fd00:66::2/128\n", server.Bytes(), client.PublicKey().Bytes())) != nil || dev.Up() != nil {
		t.Fatal("server")
	}
	raw, _ := dev.IpcGet()
	_, rest, _ := strings.Cut(raw, "listen_port=")
	port, _, _ := strings.Cut(rest, "\n")
	if port == "" || port == "0" {
		t.Fatal("port")
	}
	for _, addr := range []netip.Addr{ip, ip6} {
		l, e := s.ListenTCPAddrPort(netip.AddrPortFrom(addr, 8088))
		if e != nil {
			t.Fatal(e)
		}
		defer l.Close()
		go http.Serve(l, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			fmt.Fprint(w, r.RemoteAddr)
		}))
	}
	dns, e := s.ListenUDPAddrPort(netip.AddrPortFrom(ip, 53))
	if e != nil {
		t.Fatal(e)
	}
	defer dns.Close()
	go func() {
		b := make([]byte, 2048)
		for {
			n, remote, err := dns.ReadFrom(b)
			if err != nil {
				return
			}
			var msg dnsmessage.Message
			if msg.Unpack(b[:n]) != nil || len(msg.Questions) != 1 {
				continue
			}
			q := msg.Questions[0]
			msg.Response = true
			msg.RecursionAvailable = true
			if q.Name.String() == "tunnel.test." && q.Type == dnsmessage.TypeA {
				msg.Answers = []dnsmessage.Resource{{Header: dnsmessage.ResourceHeader{Name: q.Name, Type: q.Type, Class: q.Class, TTL: 1}, Body: &dnsmessage.AResource{A: [4]byte{10, 66, 0, 1}}}}
			}
			if out, e := msg.Pack(); e == nil {
				dns.WriteTo(out, remote)
			}
		}
	}()
	// Only disposable client parameters cross the anonymous pipe.
	json.NewEncoder(os.Stdout).Encode(map[string]string{
		"private":  base64.StdEncoding.EncodeToString(client.Bytes()),
		"public":   base64.StdEncoding.EncodeToString(server.PublicKey().Bytes()),
		"endpoint": "127.0.0.1:" + port})
	io.Copy(io.Discard, os.Stdin)
}
