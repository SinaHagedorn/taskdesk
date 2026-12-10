package main

import (
	"bytes"
	"testing"
)

func TestSpoolLinesAndOffsets(t *testing.T) {
	s := NewSpool(1 << 20)
	got := s.Write([]byte("a\nbb"))
	if len(got) != 1 || got[0].end != 2 {
		t.Fatalf("first line: %+v", got)
	}
	got = s.Write([]byte("b\n"))
	if len(got) != 1 || got[0].end != 6 || string(got[0].buf) != "bbb\n" {
		t.Fatalf("joined line: %+v", got)
	}
	if l, ok := s.After(2); !ok || len(l) != 1 {
		t.Fatalf("after 2: %v %v", l, ok)
	}
	if _, ok := s.After(1); ok {
		t.Fatal("1 is not a line end")
	}
	if l, ok := s.After(6); !ok || len(l) != 0 {
		t.Fatal("the end is fine")
	}
	s.Write([]byte("tail"))
	if f := s.Flush(); len(f) != 1 || string(f[0].buf) != "tail" {
		t.Fatalf("flush: %+v", f)
	}
}

func TestSpoolDropsOldestButNewest(t *testing.T) {
	s := NewSpool(10)
	for i := 0; i < 1000; i++ {
		s.Write([]byte("1234\n"))
	}
	if s.size > 10 || s.total != 5000 {
		t.Fatalf("size %d total %d", s.size, s.total)
	}
	if _, ok := s.After(0); ok {
		t.Fatal("dropped offset still served")
	}
	big := NewSpool(3)
	big.Write([]byte("0123456789\n"))
	if len(big.lines) != 1 {
		t.Fatal("the newest line stays even when bigger than keep")
	}
	s.Drop(4995)
	if len(s.lines) != 1 {
		t.Fatalf("ack drop: %d lines", len(s.lines))
	}
}

func TestCommands(t *testing.T) {
	var data bytes.Buffer
	var cmds []string
	c := NewCommands(func(b []byte) { data.Write(b) }, func(s string) { cmds = append(cmds, s) })
	c.Write([]byte("hi\x00no\n\x00k 1"))
	c.Write([]byte("2\n\x00eof\n"))
	if data.String() != "hi\x00no\n" {
		t.Fatalf("data %q", data.String())
	}
	if len(cmds) != 2 || cmds[0] != "k 12" || cmds[1] != "eof" {
		t.Fatalf("cmds %q", cmds)
	}
}
