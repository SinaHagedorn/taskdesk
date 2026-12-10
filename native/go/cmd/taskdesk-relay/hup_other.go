//go:build !linux

package main

import (
	"net"
	"time"
)

// peerClosed: without ppoll's POLLHUP a half-closed client cannot be told from a gone one; it stays attached until a
// write fails (the Node relay's behaviour). The relay runs on Linux servers; this only lets it build elsewhere.
func peerClosed(conn *net.UnixConn, ms int) bool {
	time.Sleep(time.Duration(ms) * time.Millisecond)
	return false
}
