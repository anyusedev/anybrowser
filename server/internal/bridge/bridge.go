package bridge

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/anyusedev/anybrowser/server/internal/availability"
	"github.com/anyusedev/anybrowser/server/internal/instances"
	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

type Role string

const (
	RoleHost  Role = "host"
	RoleRelay Role = "relay"
)

const (
	StateError     = "error"
	StateListening = "listening"
	StateConnected = "connected"
)

const maxAttempts = 3

var errStopped = &NotConnectedError{message: "Bridge stopped"}

type Timing struct {
	Request         time.Duration
	HandoverWait    time.Duration
	ReconnectGrace  time.Duration
	ReloadGrace     time.Duration
	HostChangeGrace time.Duration
	StartupGrace    time.Duration
}

func DefaultTiming() Timing {
	return Timing{
		Request:         30 * time.Second,
		HandoverWait:    5 * time.Second,
		ReconnectGrace:  5 * time.Second,
		ReloadGrace:     20 * time.Second,
		HostChangeGrace: 10 * time.Second,
	}
}

type Options struct {
	Host        string
	Port        int
	ExtensionID string
	Version     string
	Secret      string
	Timing      Timing
	Log         func(string)
}

type Status struct {
	State    string
	Role     Role
	Port     int
	Browsers []wire.Hello
	Error    string
}

type Call struct {
	Browser  string
	Instance string
	Method   string
	Params   json.RawMessage
	Agent    *wire.AgentInfo
}

type NotConnectedError struct {
	message string
	lost    bool
}

func (e *NotConnectedError) Error() string { return e.message }

func connectionLost(message string) error { return &NotConnectedError{message: message, lost: true} }

type extension struct {
	*socket
	codec     wire.Codec
	hello     *wire.Hello
	reloading bool
}

type relay struct {
	*socket
	agent     *wire.AgentInfo
	challenge string
	proven    bool
}

type Bridge struct {
	options      Options
	ctx          context.Context
	cancel       context.CancelFunc
	tasks        sync.WaitGroup
	establishing sync.Mutex

	mu           sync.Mutex
	role         Role
	port         int
	failure      string
	stopped      bool
	retrying     bool
	handingOver  bool
	server       *http.Server
	open         map[*socket]bool
	extensions   []*extension
	relays       []*relay
	upstream     *upstream
	own          []wire.AgentInfo
	activity     map[string]wire.AgentActivity
	broadcast    *time.Timer
	pending      map[string]*pending
	expected     map[instanceKey]time.Time
	startupUntil time.Time
	changed      chan struct{}
}

func New(options Options) *Bridge {
	if options.Host == "" {
		options.Host = "127.0.0.1"
	}
	if options.Log == nil {
		options.Log = func(string) {}
	}
	ctx, cancel := context.WithCancel(context.Background())
	return &Bridge{
		options:      options,
		ctx:          ctx,
		cancel:       cancel,
		port:         options.Port,
		failure:      "Starting up",
		open:         make(map[*socket]bool),
		activity:     make(map[string]wire.AgentActivity),
		pending:      make(map[string]*pending),
		expected:     make(map[instanceKey]time.Time),
		startupUntil: time.Now().Add(options.Timing.StartupGrace),
		changed:      make(chan struct{}),
	}
}

func (b *Bridge) logf(format string, args ...any) {
	b.options.Log(fmt.Sprintf(format, args...))
}

func (b *Bridge) spawn(task func()) {
	if !b.stopped {
		b.tasks.Go(task)
	}
}

func (b *Bridge) pause(duration time.Duration) bool {
	select {
	case <-time.After(duration):
		return true
	case <-b.ctx.Done():
		return false
	}
}

func (b *Bridge) Stop() {
	b.mu.Lock()
	b.stopped = true
	b.cancel()
	b.role = ""
	b.failure = errStopped.message
	b.failPending(errStopped, nil)
	b.notifyChange()
	if b.broadcast != nil {
		b.broadcast.Stop()
	}
	if b.server != nil {
		_ = b.server.Close()
	}
	for opened := range b.open {
		go opened.terminate()
	}
	b.mu.Unlock()
	b.tasks.Wait()
}

func (b *Bridge) run(opened *socket, handle func(wire.Frame), closed func()) {
	b.open[opened] = true
	b.spawn(opened.write)
	b.spawn(func() {
		opened.read(handle)
		b.mu.Lock()
		defer b.mu.Unlock()
		delete(b.open, opened)
		closed()
	})
}

func (b *Bridge) Status() Status {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.role == "" {
		return Status{State: StateError, Port: b.port, Error: b.failure}
	}
	status := Status{State: StateListening, Role: b.role, Port: b.port, Browsers: b.browsers()}
	if len(status.Browsers) > 0 {
		status.State = StateConnected
	}
	return status
}

func (b *Bridge) browsers() []wire.Hello {
	if b.role == RoleRelay {
		return slices.Clone(b.upstream.browsers)
	}
	if b.role == "" {
		return nil
	}
	return b.connected()
}

func (b *Bridge) connected() []wire.Hello {
	var found []wire.Hello
	for _, extension := range b.extensions {
		if extension.hello != nil {
			found = append(found, *extension.hello)
		}
	}
	return found
}

func (b *Bridge) Request(ctx context.Context, call Call) (json.RawMessage, error) {
	for attempt := 1; ; attempt++ {
		result, err := b.attempt(ctx, call, attempt == 1)
		var disconnected *NotConnectedError
		if !errors.As(err, &disconnected) || !disconnected.lost {
			return result, err
		}
		if !isRepeatable(call.Method) {
			return nil, connectionLost(fmt.Sprintf(
				"%s It was running %s, which may or may not have taken effect; check before trying again.",
				disconnected.message, availability.ToolName(call.Browser, call.Method),
			))
		}
		if attempt == maxAttempts {
			return nil, err
		}
		b.logf("Retrying %s after the connection to %s was lost", call.Method, call.Browser)
	}
}

func (b *Bridge) attempt(ctx context.Context, call Call, first bool) (json.RawMessage, error) {
	sent, err := b.dispatch(ctx, call, first)
	if err != nil {
		return nil, err
	}
	return b.await(ctx, sent, call.Method)
}

func (b *Bridge) dispatch(ctx context.Context, call Call, first bool) (*pending, error) {
	defer PassTurn(ctx)
	b.mu.Lock()
	defer b.mu.Unlock()
	if err := b.ready(ctx, call.Browser); err != nil {
		return nil, err
	}
	switch b.role {
	case RoleRelay:
		return b.sendToHost(call)
	case RoleHost:
		return b.sendToExtension(call, first)
	}
	return nil, &NotConnectedError{message: b.failure}
}

func (b *Bridge) sendToHost(call Call) (*pending, error) {
	return b.explained(b.relayedInstance(call.Browser, call.Instance), call, func() (*pending, error) {
		return b.send(b.upstream.socket, call, func(request wire.Request) (wire.Frame, error) {
			return wire.EncodeForHost(wire.RelayRequest{Request: request, Browser: call.Browser, Instance: call.Instance})
		})
	})
}

func (b *Bridge) relayedInstance(browser, instance string) *wire.Hello {
	var found *wire.Hello
	for i, hello := range b.upstream.browsers {
		if hello.Browser != browser || instance != "" && hello.InstanceID != instance {
			continue
		}
		if found != nil {
			return nil
		}
		found = &b.upstream.browsers[i]
	}
	return found
}

func (b *Bridge) sendToExtension(call Call, first bool) (*pending, error) {
	target, err := b.pick(call.Browser, call.Instance)
	if err != nil {
		return nil, err
	}
	sent, err := b.explained(target.hello, call, func() (*pending, error) {
		if first {
			b.recordActivity(call, *target.hello)
		}
		return b.send(target.socket, call, func(request wire.Request) (wire.Frame, error) { return target.codec.Encode(request) })
	})
	if err != nil {
		return nil, err
	}
	sent.forget = target.codec.Forget
	return sent, nil
}

func (b *Bridge) explained(connected *wire.Hello, call Call, send func() (*pending, error)) (*pending, error) {
	if connected == nil {
		return send()
	}
	hello := *connected
	tool := availability.ToolName(hello.Browser, call.Method)
	if availability.TakesArguments(call.Method) {
		if unsupported := availability.UnsupportedArguments(hello, call.Method, call.Params); len(unsupported) > 0 {
			return nil, errors.New(instances.UnsupportedArguments(hello, tool, unsupported, b.options.Version))
		}
	}
	explain := func(err error) error {
		if tool != call.Method && err.Error() == "Unknown method: "+call.Method {
			return errors.New(instances.MissingTool(hello, tool, b.options.Version))
		}
		return err
	}
	sent, err := send()
	if err != nil {
		return nil, explain(err)
	}
	sent.explain = explain
	return sent, nil
}

func (b *Bridge) pick(browser, instance string) (*extension, error) {
	var candidates []*extension
	var described []string
	for _, extension := range b.extensions {
		if extension.hello != nil && extension.hello.Browser == browser {
			candidates = append(candidates, extension)
			described = append(described, instances.Describe(*extension.hello))
		}
	}
	listed := strings.Join(described, ", ")
	switch {
	case len(candidates) == 0:
		return nil, &NotConnectedError{message: notConnected(browser)}
	case instance != "":
		for _, extension := range candidates {
			if extension.hello.InstanceID == instance {
				return extension, nil
			}
		}
		return nil, &NotConnectedError{message: fmt.Sprintf(`No %s instance "%s" is connected. Connected instances: %s.`, browser, instance, listed)}
	case len(candidates) > 1:
		return nil, fmt.Errorf("Several %s instances are connected: %s. Pass instance to choose one. %s", browser, listed, instances.IdentifyHint())
	}
	return candidates[0], nil
}

func notConnected(browser string) string {
	manifest := schema.Load()
	message := fmt.Sprintf(
		"The %s is not connected in %s. Make sure %s is open with the extension installed and enabled; it reconnects automatically within ~30 seconds.",
		manifest.ExtensionLabel, browser, browser,
	)
	if browser == "chrome" {
		message += " If the user has not installed it, they can add it from the Chrome Web Store: " + manifest.ChromeWebStoreURL
	}
	return message
}
