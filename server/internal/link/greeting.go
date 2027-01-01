package link

import (
	"bufio"
	"encoding/json"
	"net"
	"sync"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/version"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const (
	greetingTimeout = 5 * time.Second
	MoveMethod      = "anybrowser/move"
)

type Greeting struct {
	Version   string             `json:"version"`
	SessionID string             `json:"sessionId,omitempty"`
	StartedAt float64            `json:"startedAt,omitempty"`
	Project   *wire.AgentProject `json:"project,omitempty"`
	Replace   bool               `json:"replace,omitempty"`
}

type Welcome struct {
	Version  string `json:"version"`
	Accepted bool   `json:"accepted"`
}

type Conn struct {
	net.Conn
	reader *bufio.Reader

	mu sync.Mutex
}

func NewConn(conn net.Conn) *Conn {
	return &Conn{Conn: conn, reader: bufio.NewReader(conn)}
}

func (c *Conn) Read(buffer []byte) (int, error) { return c.reader.Read(buffer) }

func (c *Conn) ReadLine() ([]byte, error) { return c.reader.ReadBytes('\n') }

func (c *Conn) Write(message []byte) (int, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.Conn.Write(message)
}

func (c *Conn) send(message any) error {
	source, err := json.Marshal(message)
	if err != nil {
		return err
	}
	_, err = c.Write(append(source, '\n'))
	return err
}

func (c *Conn) receive(message any) error {
	line, err := c.ReadLine()
	if err != nil {
		return err
	}
	return json.Unmarshal(line, message)
}

func (c *Conn) AskToMove() error {
	return c.send(struct {
		JSONRPC string `json:"jsonrpc"`
		Method  string `json:"method"`
	}{"2.0", MoveMethod})
}

func (c *Conn) timed(exchange func() error) error {
	if err := c.SetDeadline(time.Now().Add(greetingTimeout)); err != nil {
		return err
	}
	if err := exchange(); err != nil {
		return err
	}
	return c.SetDeadline(time.Time{})
}

func (c *Conn) Greet(greeting Greeting) (Welcome, error) {
	var welcome Welcome
	err := c.timed(func() error {
		if err := c.send(greeting); err != nil {
			return err
		}
		return c.receive(&welcome)
	})
	return welcome, err
}

func (c *Conn) Answer(serverVersion string) (Greeting, bool, error) {
	var greeting Greeting
	accepted := false
	err := c.timed(func() error {
		if err := c.receive(&greeting); err != nil {
			return err
		}
		accepted = !greeting.Replace && !version.IsNewer(greeting.Version, serverVersion)
		return c.send(Welcome{serverVersion, accepted})
	})
	return greeting, accepted, err
}
