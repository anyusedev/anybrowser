package bridge

import (
	"context"
	"sync"

	"github.com/coder/websocket"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const maxMessageBytes = 100 << 20

type farewell struct {
	code   websocket.StatusCode
	reason string
}

type socket struct {
	conn   *websocket.Conn
	wake   chan struct{}
	closed chan struct{}

	mu       sync.Mutex
	queue    []wire.Frame
	farewell *farewell
}

func newSocket(conn *websocket.Conn) *socket {
	conn.SetReadLimit(maxMessageBytes)
	return &socket{conn: conn, wake: make(chan struct{}, 1), closed: make(chan struct{})}
}

func (s *socket) signal() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

func (s *socket) isClosed() bool {
	select {
	case <-s.closed:
		return true
	default:
		return false
	}
}

func (s *socket) send(frame wire.Frame) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.farewell != nil || s.isClosed() {
		return false
	}
	s.queue = append(s.queue, frame)
	s.signal()
	return true
}

func (s *socket) close(code int, reason string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.farewell == nil {
		s.farewell = &farewell{websocket.StatusCode(code), reason}
		s.signal()
	}
}

func (s *socket) terminate() {
	_ = s.conn.CloseNow()
}

func (s *socket) take() ([]wire.Frame, *farewell) {
	s.mu.Lock()
	defer s.mu.Unlock()
	queue := s.queue
	s.queue = nil
	return queue, s.farewell
}

func (s *socket) write() {
	for {
		select {
		case <-s.wake:
		case <-s.closed:
			return
		}
		queue, farewell := s.take()
		for _, frame := range queue {
			kind := websocket.MessageText
			if frame.Binary {
				kind = websocket.MessageBinary
			}
			if s.conn.Write(context.Background(), kind, frame.Data) != nil {
				s.terminate()
				return
			}
		}
		if farewell != nil {
			_ = s.conn.Close(farewell.code, farewell.reason)
			return
		}
	}
}

func (s *socket) read(handle func(wire.Frame)) {
	defer close(s.closed)
	defer s.terminate()
	for {
		kind, data, err := s.conn.Read(context.Background())
		if err != nil {
			return
		}
		handle(wire.Frame{Data: data, Binary: kind == websocket.MessageBinary})
	}
}
