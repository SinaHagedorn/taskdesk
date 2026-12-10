package main

import (
	"net"
	"syscall"
	"unsafe"
)

// peerClosed waits up to ms for the peer to close its socket entirely (POLLHUP: both directions shut down; a
// half-close by the peer is only POLLIN with EOF).
func peerClosed(conn *net.UnixConn, ms int) bool {
	raw, err := conn.SyscallConn()
	if err != nil {
		return true
	}
	hup := false
	raw.Control(func(fd uintptr) {
		type pollfd struct {
			fd      int32
			events  int16
			revents int16
		}
		p := pollfd{fd: int32(fd), events: 0}
		ts := syscall.NsecToTimespec(int64(ms) * 1e6)
		n, _, e := syscall.Syscall6(syscall.SYS_PPOLL, uintptr(unsafe.Pointer(&p)), 1, uintptr(unsafe.Pointer(&ts)), 0, 0, 0)
		if e == 0 && n == 1 && p.revents&(0x10|0x8|0x20) != 0 { // POLLHUP | POLLERR | POLLNVAL
			hup = true
		}
	})
	return hup
}
