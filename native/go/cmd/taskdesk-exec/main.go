//go:build linux

// taskdesk-exec: starts a connector in the place of `taskdesk run` without a Node process left in front of it.
// `taskdesk run` (kit/lib/connectors.mjs) sets up the env (keys, sign-ins) and then execve's this program, which
// execs the server. The step in between exists because a Node process hands its children things a server must not
// get: non-blocking stdin/stdout/stderr (a Python server fails on a large reply with EAGAIN) and SIGPIPE/SIGXFSZ
// ignored. Here they are put back (blocking stdio, every signal at its default, nothing blocked), then the command is
// looked up in the env's PATH and exec'd; a file without a #! line runs through /bin/sh, as execvp does.
//
// Linux only (the server, where most connectors run): the Mac keeps `taskdesk run` as the parent, as before.
//
//	taskdesk-exec <command> [args...]
package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"syscall"
	"unsafe"
)

const fail = 127

// The signal mask is per thread: the mask reset and the exec must run on the same one.
func init() { runtime.LockOSThread() }

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: taskdesk-exec <command> [args...]")
		os.Exit(2)
	}
	for fd := 0; fd <= 2; fd++ {
		syscall.SetNonblock(fd, false)
	}
	argv := os.Args[1:]
	file, err := exec.LookPath(argv[0]) // uses PATH from this process's env, which is the env given to it
	if err != nil {
		fmt.Fprintf(os.Stderr, "taskdesk: could not start %s (%v)\n", argv[0], err)
		os.Exit(fail)
	}
	env := os.Environ()
	resetSignals() // last: the Go runtime's own handlers are gone from here on
	err = syscall.Exec(file, argv, env)
	if errors.Is(err, syscall.ENOEXEC) {
		err = syscall.Exec("/bin/sh", append([]string{"sh", file}, argv[1:]...), env)
	}
	fmt.Fprintf(os.Stderr, "taskdesk: could not start %s (%v)\n", argv[0], err)
	os.Exit(fail)
}

// resetSignals: every catchable signal to SIG_DFL and an empty signal mask, for the program exec'd next (a handled
// signal resets by itself at exec, an ignored or blocked one would stay).
func resetSignals() {
	type sigaction struct {
		handler  uintptr
		flags    uint64
		restorer uintptr
		mask     uint64
	}
	var dfl sigaction // handler 0 = SIG_DFL
	for sig := 1; sig <= 64; sig++ {
		if sig == int(syscall.SIGKILL) || sig == int(syscall.SIGSTOP) {
			continue
		}
		syscall.RawSyscall6(syscall.SYS_RT_SIGACTION, uintptr(sig), uintptr(unsafe.Pointer(&dfl)), 0, 8, 0, 0)
	}
	var empty uint64
	syscall.RawSyscall6(syscall.SYS_RT_SIGPROCMASK, 2 /* SIG_SETMASK */, uintptr(unsafe.Pointer(&empty)), 0, 8, 0, 0)
}
