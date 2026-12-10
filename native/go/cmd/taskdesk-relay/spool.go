package main

// Spool and Commands: the same rules as Spool and Commands in deploy/taskdesk-relay.mjs (tested in spool_test.go).

type line struct {
	end int64
	buf []byte
}

// Spool keeps the child's stdout as lines with their end offsets; the oldest go once more than keep bytes are held.
type Spool struct {
	keep    int64
	lines   []line
	size    int64 // bytes held
	total   int64 // bytes ever written (offset of the end)
	partial []byte
}

func NewSpool(keep int64) *Spool { return &Spool{keep: keep} }

func (s *Spool) base() int64 { return s.total - s.size }

// Write adds stdout data and returns the complete lines it made.
func (s *Spool) Write(chunk []byte) []line {
	data := chunk
	if len(s.partial) > 0 {
		data = append(s.partial, chunk...)
	}
	var out []line
	at := 0
	for i := at; i < len(data); i++ {
		if data[i] == '\n' {
			out = append(out, s.add(data[at:i+1]))
			at = i + 1
		}
	}
	s.partial = append([]byte(nil), data[at:]...)
	return out
}

// Flush returns the rest of a last line without its newline (the child's stdout ended).
func (s *Spool) Flush() []line {
	if len(s.partial) == 0 {
		return nil
	}
	l := s.add(s.partial)
	s.partial = nil
	return []line{l}
}

func (s *Spool) add(b []byte) line {
	s.total += int64(len(b))
	l := line{end: s.total, buf: append([]byte(nil), b...)}
	s.lines = append(s.lines, l)
	s.size += int64(len(b))
	s.Drop(s.total - s.keep)
	return l
}

// Drop frees the lines that end at or before offset (never the newest one).
func (s *Spool) Drop(offset int64) {
	n := 0
	for len(s.lines)-n > 1 && s.lines[n].end <= offset {
		s.size -= int64(len(s.lines[n].buf))
		n++
	}
	if n > 0 {
		for i := 0; i < n; i++ {
			s.lines[i] = line{} // the buffers go now; the slice's head moves on (no copy per line)
		}
		s.lines = s.lines[n:]
	}
}

// After returns the lines after from, ok false when from is not a line end the spool still has.
func (s *Spool) After(from int64) ([]line, bool) {
	if from == s.total {
		return []line{}, true
	}
	if from < s.base() || from > s.total {
		return nil, false
	}
	for i, l := range s.lines {
		if l.end > from {
			if l.end-int64(len(l.buf)) != from {
				return nil, false
			}
			return append([]line(nil), s.lines[i:]...), true
		}
	}
	return nil, false
}

// Commands splits the client's bytes into stdin data and NUL command lines (only at the start of a line).
type Commands struct {
	onData    func([]byte)
	onCommand func(string)
	lineStart bool
	cmd       []byte
	inCmd     bool
}

func NewCommands(onData func([]byte), onCommand func(string)) *Commands {
	return &Commands{onData: onData, onCommand: onCommand, lineStart: true}
}

func (c *Commands) Write(buf []byte) {
	at := 0
	for at < len(buf) {
		if c.inCmd {
			nl := indexByte(buf, at, '\n')
			if nl < 0 {
				c.cmd = append(c.cmd, buf[at:]...)
				return
			}
			c.cmd = append(c.cmd, buf[at:nl]...)
			cmd := string(c.cmd)
			c.cmd, c.inCmd, c.lineStart = nil, false, true
			at = nl + 1
			c.onCommand(cmd)
			continue
		}
		if c.lineStart && buf[at] == 0 {
			c.inCmd, c.cmd = true, nil
			at++
			continue
		}
		nl := indexByte(buf, at, '\n')
		end := len(buf)
		if nl >= 0 {
			end = nl + 1
		}
		c.onData(buf[at:end])
		c.lineStart = nl >= 0
		at = end
	}
}

func indexByte(b []byte, from int, c byte) int {
	for i := from; i < len(b); i++ {
		if b[i] == c {
			return i
		}
	}
	return -1
}
