package connector

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/link"
)

const (
	defaultInitialize = 30 * time.Second
	defaultDrain      = time.Minute
	defaultRetry      = time.Second
	defaultMaxRetry   = 30 * time.Second
	defaultStable     = time.Minute
)

type Server struct {
	*link.Conn
	Version string
}

type Options struct {
	Input      io.Reader
	Output     io.Writer
	Connect    func(ctx context.Context, restarted bool) (*Server, error)
	Initialize time.Duration
	Drain      time.Duration
	Retry      time.Duration
	MaxRetry   time.Duration
	Stable     time.Duration
	Log        func(string)
}

type request struct {
	line   []byte
	method string
}

type attached struct {
	*Server
	since          time.Time
	draining       bool
	clientRequests map[string]request
	serverRequests map[string]struct{}
}

type incoming struct {
	from *attached
	line []byte
	err  error
}

type attempt struct {
	server *Server
	err    error
}

type connector struct {
	options     Options
	ctx         context.Context
	fromClient  chan []byte
	fromServer  chan incoming
	attempts    chan attempt
	expired     chan *attached
	active      *attached
	draining    map[*attached]struct{}
	connecting  bool
	initialize  []byte
	initialized []byte
	queued      [][]byte
	version     string
	crashes     int
	failures    int
}

func setDefault(duration *time.Duration, fallback time.Duration) {
	if *duration == 0 {
		*duration = fallback
	}
}

func Run(ctx context.Context, options Options) error {
	setDefault(&options.Initialize, defaultInitialize)
	setDefault(&options.Drain, defaultDrain)
	setDefault(&options.Retry, defaultRetry)
	setDefault(&options.MaxRetry, defaultMaxRetry)
	setDefault(&options.Stable, defaultStable)
	if options.Log == nil {
		options.Log = func(string) {}
	}
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	c := &connector{
		options:    options,
		ctx:        ctx,
		fromClient: make(chan []byte),
		fromServer: make(chan incoming),
		attempts:   make(chan attempt),
		expired:    make(chan *attached),
		draining:   make(map[*attached]struct{}),
	}
	defer c.close()
	go c.readClient()
	c.connect(false, 0)
	return c.run()
}

func (c *connector) readClient() {
	defer close(c.fromClient)
	reader := bufio.NewReader(c.options.Input)
	for {
		line, err := reader.ReadBytes('\n')
		if len(line) > 0 {
			deliver(c.ctx, c.fromClient, terminated(line))
		}
		if err != nil {
			return
		}
	}
}

func deliver[T any](ctx context.Context, to chan<- T, value T) bool {
	select {
	case to <- value:
		return true
	case <-ctx.Done():
		return false
	}
}

func (c *connector) readServer(from *attached) {
	for {
		line, err := from.ReadLine()
		if !deliver(c.ctx, c.fromServer, incoming{from, line, err}) || err != nil {
			return
		}
	}
}

func (c *connector) close() {
	if c.active != nil {
		_ = c.active.Close()
	}
	for old := range c.draining {
		_ = old.Close()
	}
}

func (c *connector) run() error {
	for {
		var err error
		select {
		case <-c.ctx.Done():
			return nil
		case line, open := <-c.fromClient:
			if !open {
				return nil
			}
			c.receiveFromClient(line)
		case received := <-c.fromServer:
			err = c.receiveFromServer(received)
		case result := <-c.attempts:
			err = c.finishConnecting(result)
		case old := <-c.expired:
			if _, waiting := c.draining[old]; waiting {
				_ = old.Close()
			}
		}
		if err != nil {
			return err
		}
	}
}

func (c *connector) logf(format string, arguments ...any) {
	c.options.Log(fmt.Sprintf(format, arguments...))
}

func (c *connector) toClient(line []byte) error {
	_, err := c.options.Output.Write(line)
	return err
}

func (c *connector) receiveFromClient(line []byte) {
	parsed := parse(line)
	switch parsed.Method {
	case "initialize":
		c.initialize = line
	case "notifications/initialized":
		c.initialized = line
	}
	if c.active == nil {
		c.queued = append(c.queued, line)
		return
	}
	owner := c.route(parsed, line)
	_, _ = owner.Write(line)
	c.finishDraining(owner)
}

func (c *connector) route(parsed message, line []byte) *attached {
	if cancelled := parsed.cancels(); cancelled != "" {
		return c.ownerOf(func(s *attached) bool { _, ok := s.clientRequests[cancelled]; return ok })
	}
	switch key := parsed.key(); {
	case parsed.isRequest():
		c.active.clientRequests[key] = request{line, parsed.Method}
	case parsed.isResponse():
		owner := c.ownerOf(func(s *attached) bool { _, ok := s.serverRequests[key]; return ok })
		delete(owner.serverRequests, key)
		return owner
	}
	return c.active
}

func (c *connector) ownerOf(owns func(*attached) bool) *attached {
	for old := range c.draining {
		if owns(old) {
			return old
		}
	}
	return c.active
}

func (c *connector) receiveFromServer(received incoming) error {
	from := received.from
	if received.err != nil {
		return c.lose(from, received.err)
	}
	parsed := parse(received.line)
	if parsed.Method == link.MoveMethod {
		if from == c.active && !c.connecting {
			c.connect(false, 0)
		}
		return nil
	}
	switch {
	case parsed.isRequest():
		from.serverRequests[parsed.key()] = struct{}{}
	case parsed.isResponse():
		delete(from.clientRequests, parsed.key())
	}
	err := c.toClient(received.line)
	c.finishDraining(from)
	return err
}

func (c *connector) finishDraining(old *attached) {
	if _, waiting := c.draining[old]; waiting && len(old.clientRequests) == 0 && len(old.serverRequests) == 0 {
		_ = old.Close()
	}
}

func (c *connector) lose(lost *attached, cause error) error {
	_ = lost.Close()
	if _, waiting := c.draining[lost]; waiting {
		delete(c.draining, lost)
		for key := range lost.clientRequests {
			if err := c.toClient(errorAnswer(key, updatedMessage)); err != nil {
				return err
			}
		}
		return nil
	}
	if lost != c.active {
		return nil
	}
	c.logf("Lost the connection to anybrowser server %s: %v", lost.Version, cause)
	c.active = nil
	for key, cutOff := range lost.clientRequests {
		if cutOff.method == "initialize" {
			c.queued = slices.Insert(c.queued, 0, cutOff.line)
			continue
		}
		if cutOff.method != "tools/call" {
			c.queued = append(c.queued, cutOff.line)
			continue
		}
		if err := c.toClient(errorAnswer(key, cutOffMessage)); err != nil {
			return err
		}
	}
	if time.Since(lost.since) < c.options.Stable {
		c.crashes++
	} else {
		c.crashes = 0
	}
	c.failures = 0
	if !c.connecting {
		c.connect(true, c.backOff())
	}
	return nil
}

func (c *connector) backOff() time.Duration {
	failures := c.failures + c.crashes - 1
	if failures < 0 {
		return 0
	}
	return min(c.options.Retry<<min(failures, 16), c.options.MaxRetry)
}

func (c *connector) connect(restarted bool, after time.Duration) {
	c.connecting = true
	initialize, initialized := c.initialize, c.initialized
	for _, line := range c.queued {
		switch parse(line).Method {
		case "initialize":
			initialize = nil
		case "notifications/initialized":
			initialized = nil
		}
	}
	go func() {
		select {
		case <-time.After(after):
		case <-c.ctx.Done():
			return
		}
		server, err := c.options.Connect(c.ctx, restarted)
		if err == nil && initialize != nil {
			if err = c.introduce(server, initialize, initialized); err != nil {
				_ = server.Close()
			}
		}
		if !deliver(c.ctx, c.attempts, attempt{server, err}) && err == nil {
			_ = server.Close()
		}
	}()
}

func (c *connector) introduce(server *Server, initialize, initialized []byte) error {
	if err := server.SetDeadline(time.Now().Add(c.options.Initialize)); err != nil {
		return err
	}
	if _, err := server.Write(replayed(initialize)); err != nil {
		return err
	}
	for {
		line, err := server.ReadLine()
		if err != nil {
			return err
		}
		answer := parse(line)
		if answer.key() != initializeID {
			continue
		}
		if answer.Error != nil {
			return errors.New("the server refused the agent")
		}
		break
	}
	if initialized != nil {
		if _, err := server.Write(initialized); err != nil {
			return err
		}
	}
	return server.SetDeadline(time.Time{})
}

func (c *connector) finishConnecting(result attempt) error {
	c.connecting = false
	if result.err != nil {
		c.logf("Could not reach an anybrowser server: %v", result.err)
		if c.active != nil {
			return nil
		}
		c.failures++
		err := c.rejectQueued()
		c.connect(true, max(c.backOff(), c.options.Retry))
		return err
	}
	previous := c.active
	c.failures = 0
	c.active = &attached{
		Server: result.server, since: time.Now(),
		clientRequests: make(map[string]request), serverRequests: make(map[string]struct{}),
	}
	go c.readServer(c.active)
	if previous != nil {
		c.drain(previous)
	}
	queued := c.queued
	c.queued = nil
	for _, line := range queued {
		c.receiveFromClient(line)
	}
	return c.announce(result.server.Version)
}

func (c *connector) announce(version string) error {
	changed := c.version != "" && c.version != version
	c.version = version
	if !changed {
		return nil
	}
	for _, method := range listsChanged {
		if err := c.toClient(notification(method)); err != nil {
			return err
		}
	}
	return nil
}

func (c *connector) drain(old *attached) {
	c.draining[old] = struct{}{}
	timer := time.AfterFunc(c.options.Drain, func() { deliver(c.ctx, c.expired, old) })
	context.AfterFunc(c.ctx, func() { timer.Stop() })
	c.finishDraining(old)
}

func (c *connector) rejectQueued() error {
	queued := c.queued
	c.queued = nil
	for _, line := range queued {
		switch parsed := parse(line); {
		case parsed.Method == "initialize" || parsed.Method == "notifications/initialized":
			c.queued = append(c.queued, line)
		case parsed.isRequest():
			if err := c.toClient(errorAnswer(parsed.key(), restartingAdvice)); err != nil {
				return err
			}
		}
	}
	return nil
}
