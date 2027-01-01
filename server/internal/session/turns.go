package session

import (
	"bufio"
	"encoding/json"
	"io"
	"sync"
	"time"
)

const claimTimeout = time.Second

type turn struct {
	claimed chan struct{}
	passed  chan struct{}
	claim   func()
	pass    func()
}

func newTurn() *turn {
	t := &turn{claimed: make(chan struct{}), passed: make(chan struct{})}
	t.claim = sync.OnceFunc(func() { close(t.claimed) })
	t.pass = sync.OnceFunc(func() { close(t.passed) })
	return t
}

func (t *turn) wait() {
	select {
	case <-t.claimed:
		<-t.passed
	case <-time.After(claimTimeout):
	}
}

type turns struct {
	io.ReadWriteCloser
	lines *bufio.Reader
	rest  []byte

	mu      sync.Mutex
	current *turn
}

func inTurns(stream io.ReadWriteCloser) *turns {
	return &turns{ReadWriteCloser: stream, lines: bufio.NewReader(stream)}
}

func (t *turns) Read(buffer []byte) (int, error) {
	if len(t.rest) == 0 {
		if last := t.latest(); last != nil {
			last.wait()
		}
		line, err := t.lines.ReadBytes('\n')
		if len(line) == 0 {
			return 0, err
		}
		t.rest = line
		t.begin(callsTool(line))
	}
	count := copy(buffer, t.rest)
	t.rest = t.rest[count:]
	return count, nil
}

func (t *turns) latest() *turn {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.current
}

func (t *turns) begin(needed bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.current = nil
	if needed {
		t.current = newTurn()
	}
}

func (t *turns) claim() (pass func()) {
	current := t.latest()
	if current == nil {
		return func() {}
	}
	current.claim()
	return current.pass
}

func callsTool(line []byte) bool {
	type message struct {
		Method string `json:"method"`
	}
	var single message
	if json.Unmarshal(line, &single) == nil {
		return single.Method == "tools/call"
	}
	var batch []message
	_ = json.Unmarshal(line, &batch)
	for _, entry := range batch {
		if entry.Method == "tools/call" {
			return true
		}
	}
	return false
}
