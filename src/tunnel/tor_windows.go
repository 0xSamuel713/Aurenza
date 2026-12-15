// SPDX-License-Identifier: MPL-2.0
package main

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// This controller starts exactly the packaged daemon. No caller-supplied
// executable, port, control string or torrc is accepted.
func tor() error {
	exe, err := os.Executable()
	if err != nil {
		return invalid
	}
	path := filepath.Join(filepath.Dir(exe), "tor", "tor.exe")
	raw, err := os.ReadFile(path)
	if err != nil || fmt.Sprintf("%x", sha256.Sum256(raw)) != "67a4e82af0ff88e04d0cda06d185ce9f140001f182d485295f6e0442925abf43" {
		return invalid
	}
	dir, err := os.Getwd()
	if err != nil {
		return invalid
	}
	if filepath.Base(dir) != "serein-tor" {
		return invalid
	}
	// tor.exe canonicalizes -f paths through the Windows ANSI code page.
	// Use a fixed stdin config so an isolated Unicode profile stays usable.
	cmd := exec.Command(path, "-f", "-", "--DataDirectory", "data", "--DisableNetwork", "1",
		"--SocksPort", "auto IsolateSOCKSAuth", "--ControlPort", "auto", "--ControlPortWriteToFile", "control",
		"--CookieAuthentication", "1", "--CookieAuthFile", "session.cookie", "--AvoidDiskWrites", "1",
		"--__OwningControllerProcess", strconv.Itoa(os.Getpid()), "--Log", "err stdout")
	cmd.Stdin = strings.NewReader("# Aurenza isolated session\n")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	if err = cmd.Start(); err != nil {
		return invalid
	}
	exited := make(chan struct{})
	go func() { cmd.Wait(); close(exited) }()
	defer func() { cmd.Process.Kill(); <-exited }()
	var c net.Conn
	var cookie []byte
	for i := 0; i < 100; i++ {
		select {
		case <-exited:
			return invalid
		case <-time.After(100 * time.Millisecond):
		}
		data, _ := os.ReadFile("control")
		cookie, _ = os.ReadFile("session.cookie")
		endpoint := strings.TrimPrefix(strings.TrimSpace(string(data)), "PORT=")
		h, _, e := net.SplitHostPort(endpoint)
		if e == nil && h == "127.0.0.1" && len(cookie) == 32 {
			c, e = net.DialTimeout("tcp4", endpoint, time.Second)
			if e == nil {
				break
			}
		}
	}
	if c == nil {
		return invalid
	}
	defer c.Close()
	rd := bufio.NewReader(c)
	request := func(command string) (string, error) {
		c.SetDeadline(time.Now().Add(3 * time.Second))
		if _, e := fmt.Fprintf(c, "%s\r\n", command); e != nil {
			return "", invalid
		}
		result := ""
		for i := 0; i < 16; i++ {
			line, e := rd.ReadString('\n')
			if e != nil || len(line) < 5 || !strings.HasPrefix(line, "250") {
				return "", invalid
			}
			if line[3] == ' ' {
				if strings.HasPrefix(line[4:], "DisableNetwork=") {
					result += line[4:]
				}
				return result, nil
			}
			result += line[4:]
		}
		return "", invalid
	}
	if _, err = request("AUTHENTICATE " + hex.EncodeToString(cookie)); err != nil {
		return invalid
	}
	if _, err = request("TAKEOWNERSHIP"); err != nil {
		return invalid
	}
	action := make(chan string)
	go func() {
		s := bufio.NewScanner(os.Stdin)
		for s.Scan() {
			action <- s.Text()
		}
		close(action)
	}()
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	enc := json.NewEncoder(os.Stdout)
	enabled := false
	for {
		flags, err := request("GETCONF DisableNetwork")
		if err != nil || strings.TrimSpace(flags) != "DisableNetwork="+map[bool]string{true: "0", false: "1"}[enabled] {
			return invalid
		}
		info, e := request("GETINFO status/bootstrap-phase status/circuit-established net/listeners/socks")
		if e != nil {
			return invalid
		}
		progress := 0
		if _, x, ok := strings.Cut(info, "PROGRESS="); ok {
			fmt.Sscanf(x, "%d", &progress)
		}
		var port int
		for _, field := range strings.Fields(info) {
			if sock, ok := strings.CutPrefix(field, "net/listeners/socks="); ok {
				h, p, _ := net.SplitHostPort(strings.Trim(sock, "\""))
				if h == "127.0.0.1" {
					port, _ = strconv.Atoi(p)
				}
			}
		}
		established := enabled && progress == 100 && port > 0 && strings.Contains(info, "status/circuit-established=1")
		if enc.Encode(map[string]any{"enabled": enabled, "established": established, "progress": progress, "port": port}) != nil {
			return invalid
		}
		select {
		case <-exited:
			return invalid
		case <-tick.C:
		case op := <-action:
			switch op {
			case "connect":
				if _, err = request("SETCONF DisableNetwork=0"); err != nil {
					return invalid
				}
				enabled = true
			case "renew":
				if !established {
					return invalid
				}
				if _, err = request("SIGNAL NEWNYM"); err != nil {
					return invalid
				}
			default:
				request("SIGNAL SHUTDOWN")
				return nil
			}
		}
	}
}
