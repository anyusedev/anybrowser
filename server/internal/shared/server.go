package shared

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"sync"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/bridge"
	"github.com/anyusedev/anybrowser/server/internal/link"
	"github.com/anyusedev/anybrowser/server/internal/session"
	"github.com/anyusedev/anybrowser/server/internal/version"
)

const (
	startupGrace      = 10 * time.Second
	defaultIdle       = 10 * time.Minute
	defaultSuccessor  = 15 * time.Second
	defaultDrain      = time.Minute
	defaultFirstCheck = time.Minute
	defaultCheckEvery = time.Hour
	pollInterval      = 50 * time.Millisecond
)

var ErrAlreadyRunning = errors.New("another server is already running")

type Options struct {
	Endpoint     link.Endpoint
	Version      string
	Home         string
	ExtensionID  string
	Resume       bool
	Idle         time.Duration
	SuccessorMax time.Duration
	DrainMax     time.Duration
	FirstCheck   time.Duration
	CheckEvery   time.Duration
	Update       func(ctx context.Context) error
	Log          func(string)
}

type Server struct {
	options  Options
	bridge   *bridge.Bridge
	sessions *session.Server

	mu      sync.Mutex
	conns   map[*link.Conn]struct{}
	changed chan struct{}
}

func New(options Options) *Server {
	setDefault(&options.Idle, defaultIdle)
	setDefault(&options.SuccessorMax, defaultSuccessor)
	setDefault(&options.DrainMax, defaultDrain)
	setDefault(&options.FirstCheck, defaultFirstCheck)
	setDefault(&options.CheckEvery, defaultCheckEvery)
	if options.Log == nil {
		options.Log = func(string) {}
	}
	timing := bridge.DefaultTiming()
	if options.Resume {
		timing.StartupGrace = startupGrace
	}
	secret, err := options.Endpoint.Secret()
	if err != nil {
		options.Log("Could not read the secret that agent sessions share: " + err.Error())
	}
	browsers := bridge.New(bridge.Options{
		Port: options.Endpoint.Port, ExtensionID: options.ExtensionID, Version: options.Version, Secret: secret, Timing: timing, Log: options.Log,
	})
	return &Server{
		options:  options,
		bridge:   browsers,
		sessions: session.NewServer(session.Options{Bridge: browsers, Version: options.Version, Home: options.Home}),
		conns:    make(map[*link.Conn]struct{}),
		changed:  make(chan struct{}, 1),
	}
}

func setDefault(duration *time.Duration, fallback time.Duration) {
	if *duration == 0 {
		*duration = fallback
	}
}

func (s *Server) logf(format string, arguments ...any) {
	s.options.Log(fmt.Sprintf(format, arguments...))
}

func (s *Server) StartBridge() {
	if _, err := s.bridge.Start(); err != nil {
		s.options.Log(err.Error())
	}
}

func (s *Server) Attach(ctx context.Context, conn *link.Conn, greeting link.Greeting) {
	s.track(conn, true)
	defer s.track(conn, false)
	identity := session.Identity{SessionID: greeting.SessionID, StartedAt: time.UnixMilli(int64(greeting.StartedAt)), Project: greeting.Project}
	if err := s.sessions.Serve(ctx, conn, identity); err != nil && ctx.Err() == nil && !errors.Is(err, net.ErrClosed) {
		s.logf("A session ended: %v", err)
	}
	_ = conn.Close()
}

func (s *Server) track(conn *link.Conn, present bool) {
	s.mu.Lock()
	if present {
		s.conns[conn] = struct{}{}
	} else {
		delete(s.conns, conn)
	}
	s.mu.Unlock()
	select {
	case s.changed <- struct{}{}:
	default:
	}
}

func (s *Server) open() []*link.Conn {
	s.mu.Lock()
	defer s.mu.Unlock()
	conns := make([]*link.Conn, 0, len(s.conns))
	for conn := range s.conns {
		conns = append(conns, conn)
	}
	return conns
}

func (s *Server) Run(ctx context.Context) error {
	var attached sync.WaitGroup
	defer attached.Wait()
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	lock, listener, err := s.claim(ctx)
	if err != nil {
		return err
	}
	s.StartBridge()
	defer s.bridge.Stop()
	s.logf("anybrowser server %s is running in process %d", s.options.Version, os.Getpid())
	if s.options.Update != nil {
		attached.Go(func() { s.checkForUpdates(ctx) })
	}
	for {
		replaced := s.serve(ctx, listener, &attached)
		_ = listener.Close()
		lock.Release()
		if !replaced {
			return nil
		}
		if s.successorAppears(ctx) {
			s.drain(ctx)
			return nil
		}
		s.logf("The newer server did not start, so %s carries on", s.options.Version)
		if lock, listener, err = s.claim(ctx); err != nil {
			s.drain(ctx)
			return nil
		}
	}
}

func (s *Server) checkForUpdates(ctx context.Context) {
	next := time.NewTimer(s.options.FirstCheck)
	defer next.Stop()
	for {
		select {
		case <-next.C:
			if err := s.options.Update(ctx); err != nil && ctx.Err() == nil {
				s.logf("Could not update: %v", err)
			}
			next.Reset(s.options.CheckEvery)
		case <-ctx.Done():
			return
		}
	}
}

func (s *Server) claim(ctx context.Context) (*link.Lock, net.Listener, error) {
	endpoint := s.options.Endpoint
	if err := endpoint.Prepare(); err != nil {
		return nil, nil, err
	}
	deadline := time.Now().Add(s.options.SuccessorMax)
	for {
		lock, locked, err := endpoint.TryLock()
		if err != nil {
			return nil, nil, err
		}
		if locked {
			listener, err := endpoint.Listen()
			if err != nil {
				lock.Release()
				return nil, nil, err
			}
			return lock, listener, nil
		}
		if running, err := s.askToReplace(ctx); err == nil && !version.IsNewer(s.options.Version, running) {
			return nil, nil, fmt.Errorf("%w: version %s", ErrAlreadyRunning, running)
		}
		if time.Now().After(deadline) {
			return nil, nil, errors.New("another server holds the lock but does not answer")
		}
		if !pause(ctx) {
			return nil, nil, ctx.Err()
		}
	}
}

func pause(ctx context.Context) bool {
	select {
	case <-time.After(pollInterval):
		return true
	case <-ctx.Done():
		return false
	}
}

func (s *Server) askToReplace(ctx context.Context) (string, error) {
	dialled, err := s.options.Endpoint.Dial(ctx)
	if err != nil {
		return "", err
	}
	defer dialled.Close()
	welcome, err := link.NewConn(dialled).Greet(link.Greeting{Version: s.options.Version, Replace: true})
	return welcome.Version, err
}

func (s *Server) successorAppears(ctx context.Context) bool {
	deadline := time.Now().Add(s.options.SuccessorMax)
	for time.Now().Before(deadline) {
		if running, err := s.askToReplace(ctx); err == nil && version.IsNewer(running, s.options.Version) {
			return true
		}
		if !pause(ctx) {
			return false
		}
	}
	return false
}

func (s *Server) serve(ctx context.Context, listener net.Listener, attached *sync.WaitGroup) bool {
	replace := make(chan struct{}, 1)
	accepting := make(chan struct{})
	go func() {
		defer close(accepting)
		for {
			accepted, err := listener.Accept()
			if err != nil {
				return
			}
			attached.Go(func() { s.welcome(ctx, link.NewConn(accepted), replace) })
		}
	}()
	idle := time.NewTimer(s.options.Idle)
	defer idle.Stop()
	for {
		select {
		case <-ctx.Done():
			return false
		case <-accepting:
			return false
		case <-replace:
			return true
		case <-s.changed:
			idle.Reset(s.options.Idle)
		case <-idle.C:
			if len(s.open()) == 0 {
				s.logf("No agent used the server for %s, so it stops", s.options.Idle)
				return false
			}
			idle.Reset(s.options.Idle)
		}
	}
}

func (s *Server) welcome(ctx context.Context, conn *link.Conn, replace chan<- struct{}) {
	greeting, accepted, err := conn.Answer(s.options.Version)
	if err == nil && accepted {
		s.Attach(ctx, conn, greeting)
		return
	}
	_ = conn.Close()
	if err == nil && greeting.Replace && version.IsNewer(greeting.Version, s.options.Version) {
		s.logf("Making way for anybrowser server %s", greeting.Version)
		select {
		case replace <- struct{}{}:
		default:
		}
	}
}

func (s *Server) drain(ctx context.Context) {
	for _, conn := range s.open() {
		_ = conn.AskToMove()
	}
	deadline := time.After(s.options.DrainMax)
	for len(s.open()) > 0 {
		select {
		case <-s.changed:
		case <-deadline:
			return
		case <-ctx.Done():
			return
		}
	}
}
