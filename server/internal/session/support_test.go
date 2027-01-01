package session

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/anyusedev/anybrowser/server/internal/bridge"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const (
	home     = "/home/ada"
	patience = 10 * time.Second
)

type object = map[string]any

type answerer func(call bridge.Call, params object) (any, error)

type fakeBridge struct {
	answer answerer

	mu     sync.Mutex
	status bridge.Status
	calls  []bridge.Call
	agents []wire.AgentInfo
}

func newBridge(answer answerer, browsers ...wire.Hello) *fakeBridge {
	fake := &fakeBridge{answer: answer}
	fake.connect(browsers...)
	return fake
}

func (b *fakeBridge) connect(browsers ...wire.Hello) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.status = bridge.Status{State: bridge.StateConnected, Role: bridge.RoleHost, Port: 17373, Browsers: browsers}
	if len(browsers) == 0 {
		b.status.State = bridge.StateListening
	}
}

func (b *fakeBridge) Status() bridge.Status {
	b.mu.Lock()
	defer b.mu.Unlock()
	status := b.status
	status.Browsers = append([]wire.Hello{}, status.Browsers...)
	return status
}

func (b *fakeBridge) Ready(context.Context, string) error { return nil }

func (b *fakeBridge) Request(ctx context.Context, call bridge.Call) (json.RawMessage, error) {
	b.mu.Lock()
	b.calls = append(b.calls, call)
	b.mu.Unlock()
	bridge.PassTurn(ctx)
	var params object
	if err := json.Unmarshal(call.Params, &params); err != nil {
		return nil, err
	}
	if b.answer == nil {
		return json.RawMessage("null"), nil
	}
	result, err := b.answer(call, params)
	if err != nil {
		return nil, err
	}
	return json.Marshal(result)
}

func (b *fakeBridge) SetAgents(agents []wire.AgentInfo) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.agents = agents
}

func (b *fakeBridge) listed() []wire.AgentInfo {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.agents
}

func (b *fakeBridge) requested() []bridge.Call {
	b.mu.Lock()
	defer b.mu.Unlock()
	return append([]bridge.Call{}, b.calls...)
}

func (b *fakeBridge) methods() []string {
	var methods []string
	for _, call := range b.requested() {
		methods = append(methods, call.Method)
	}
	return methods
}

func (b *fakeBridge) wantLast(t *testing.T, browser, instance, method, params string) {
	t.Helper()
	calls := b.requested()
	if len(calls) == 0 {
		t.Fatal("nothing reached the browser")
	}
	last := calls[len(calls)-1]
	if last.Browser != browser || last.Instance != instance || last.Method != method {
		t.Errorf("got %s %q %s, want %s %q %s", last.Browser, last.Instance, last.Method, browser, instance, method)
	}
	wantJSON(t, string(last.Params), params)
}

func always(result any) answerer {
	return func(bridge.Call, object) (any, error) { return result, nil }
}

func alwaysFail(message string) answerer {
	return func(bridge.Call, object) (any, error) { return nil, errors.New(message) }
}

func unknownMethod(call bridge.Call, _ object) (any, error) {
	return nil, errors.New("Unknown method: " + call.Method)
}

func startServer(fake *fakeBridge, interval time.Duration) *Server {
	return NewServer(Options{Bridge: fake, Version: "1.2.3", Home: home, ProgressInterval: interval})
}

type agent struct {
	*mcp.ClientSession
	t      *testing.T
	served chan error
}

func join(t *testing.T, server *Server, identity Identity, client *mcp.Client) *agent {
	t.Helper()
	clientSide, serverSide := net.Pipe()
	served := make(chan error, 1)
	go func() { served <- server.Serve(context.WithoutCancel(t.Context()), serverSide, identity) }()
	connection, err := client.Connect(t.Context(), &mcp.IOTransport{Reader: clientSide, Writer: clientSide}, nil)
	if err != nil {
		t.Fatal(err)
	}
	joined := &agent{connection, t, served}
	t.Cleanup(joined.leave)
	return joined
}

func (a *agent) leave() {
	_ = a.Close()
	select {
	case <-a.served:
	case <-time.After(patience):
		a.t.Error("the server kept a session whose agent left")
	}
	a.served <- nil
}

func plainClient() *mcp.Client {
	return mcp.NewClient(&mcp.Implementation{Name: "contract-test", Version: "0.0.1"}, nil)
}

func connect(t *testing.T, fake *fakeBridge) *agent {
	t.Helper()
	return join(t, startServer(fake, 0), Identity{}, plainClient())
}

func (a *agent) call(tool string, arguments object) *mcp.CallToolResult {
	a.t.Helper()
	result, err := a.CallTool(a.t.Context(), &mcp.CallToolParams{Name: tool, Arguments: arguments})
	if err != nil {
		a.t.Fatal(err)
	}
	return result
}

func (a *agent) succeed(tool string, arguments object) []string {
	a.t.Helper()
	result := a.call(tool, arguments)
	if result.IsError {
		a.t.Fatalf("%s failed: %s", tool, texts(result))
	}
	return texts(result)
}

func (a *agent) fail(tool string, arguments object) string {
	a.t.Helper()
	result := a.call(tool, arguments)
	if !result.IsError {
		a.t.Fatalf("%s should fail, got %s", tool, texts(result))
	}
	return texts(result)[0]
}

func texts(result *mcp.CallToolResult) []string {
	var parts []string
	for _, content := range result.Content {
		if text, ok := content.(*mcp.TextContent); ok {
			parts = append(parts, text.Text)
		}
	}
	return parts
}

func parsed(t *testing.T, text string) any {
	t.Helper()
	var value any
	if err := json.Unmarshal([]byte(text), &value); err != nil {
		t.Fatalf("%v: %s", err, text)
	}
	return value
}

func mustMarshal(t *testing.T, value any) string {
	t.Helper()
	source, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	return string(source)
}

func wantJSON(t *testing.T, got, want string) {
	t.Helper()
	if !reflect.DeepEqual(parsed(t, got), parsed(t, want)) {
		t.Errorf("got  %s\nwant %s", got, want)
	}
}

func wantText(t *testing.T, got, part string) {
	t.Helper()
	if !strings.Contains(got, part) {
		t.Errorf("got %q, want it to contain %q", got, part)
	}
}

func eventually(t *testing.T, what string, holds func() bool) {
	t.Helper()
	deadline := time.Now().Add(patience)
	for !holds() {
		if time.Now().After(deadline) {
			t.Fatalf("still waiting: %s", what)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func chrome(instanceID, name string) wire.Hello {
	return wire.Hello{ProtocolVersion: 1, ExtensionVersion: "1.0.0", UserAgent: "test", Browser: "chrome", InstanceID: instanceID, Label: "Chrome", Name: name}
}

func other(browser, label, instanceID string) wire.Hello {
	return wire.Hello{ProtocolVersion: 1, ExtensionVersion: "1.0.0", UserAgent: "test", Browser: browser, InstanceID: instanceID, Label: label}
}
