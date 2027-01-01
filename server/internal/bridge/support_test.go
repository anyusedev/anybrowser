package bridge

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const (
	chromeOrigin  = "chrome-extension://abcdefghijklmnopabcdefghijklmnop"
	safariOrigin  = "safari-web-extension://0A1B2C3D-0000-1111-2222-333344445555"
	firefoxOrigin = "moz-extension://1b2c3d4e-0000-4000-8000-123456789abc"
	patience      = 10 * time.Second
)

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

func startBridge(t *testing.T, change func(*Options)) *Bridge {
	t.Helper()
	options := Options{Timing: Timing{Request: 30 * time.Second, HandoverWait: time.Second}}
	if change != nil {
		change(&options)
	}
	b := New(options)
	t.Cleanup(b.Stop)
	if _, err := b.Start(); err != nil {
		t.Fatal(err)
	}
	return b
}

func joinBridge(t *testing.T, host *Bridge, change func(*Options)) *Bridge {
	t.Helper()
	return startBridge(t, func(options *Options) {
		options.Port = host.Status().Port
		if change != nil {
			change(options)
		}
	})
}

func dial(t *testing.T, port int, path, origin string, subprotocols ...string) (*websocket.Conn, error) {
	t.Helper()
	header := http.Header{}
	if origin != "" {
		header.Set("Origin", origin)
	}
	ctx, cancel := context.WithTimeout(t.Context(), patience)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, fmt.Sprintf("ws://127.0.0.1:%d%s", port, path), &websocket.DialOptions{HTTPHeader: header, Subprotocols: subprotocols})
	if err == nil {
		t.Cleanup(func() { _ = conn.CloseNow() })
	}
	return conn, err
}

type handler func(method string, params json.RawMessage) (any, error)

func always(result any) handler {
	return func(string, json.RawMessage) (any, error) { return result, nil }
}

func echo(method string, params json.RawMessage) (any, error) {
	if method == "boom" {
		return nil, errors.New("kaboom")
	}
	return map[string]any{"method": method, "params": params}, nil
}

type received struct {
	Type   string              `json:"type"`
	ID     string              `json:"id"`
	Method string              `json:"method"`
	Params json.RawMessage     `json:"params"`
	Agent  *wire.AgentInfo     `json:"agent"`
	Agents []wire.AgentSession `json:"agents"`
}

type fakeExtension struct {
	t      *testing.T
	conn   *websocket.Conn
	origin string
	hello  wire.Hello
	handle handler
	closed chan websocket.StatusCode

	mu       sync.Mutex
	messages []received
}

func chrome() wire.Hello { return wire.Hello{Browser: "chrome"} }

func named(instanceID, label, name string) wire.Hello {
	return wire.Hello{Browser: "chrome", InstanceID: instanceID, Label: label, Name: name}
}

func originOf(browser string) string {
	return map[string]string{"safari": safariOrigin, "firefox": firefoxOrigin}[browser]
}

func (e *fakeExtension) send(message any) {
	data, err := json.Marshal(message)
	if err != nil {
		e.t.Error(err)
		return
	}
	_ = e.conn.Write(context.Background(), websocket.MessageText, data)
}

func (e *fakeExtension) sayHello() {
	hello := map[string]any{"type": "hello", "protocolVersion": 1, "extensionVersion": cmp.Or(e.hello.ExtensionVersion, "0.1.0"), "userAgent": "test"}
	for key, value := range map[string]string{"browser": e.hello.Browser, "instanceId": e.hello.InstanceID, "label": e.hello.Label, "name": e.hello.Name} {
		if value != "" {
			hello[key] = value
		}
	}
	e.send(hello)
}

func (e *fakeExtension) answer(id string, result any) {
	e.send(map[string]any{"type": "response", "id": id, "ok": true, "result": result})
}

func (e *fakeExtension) listen() {
	for {
		_, data, err := e.conn.Read(context.Background())
		if err != nil {
			e.closed <- websocket.CloseStatus(err)
			return
		}
		var message received
		if err := json.Unmarshal(data, &message); err != nil {
			e.t.Error(err)
			return
		}
		e.mu.Lock()
		e.messages = append(e.messages, message)
		e.mu.Unlock()
		if message.Type != "request" || e.handle == nil {
			continue
		}
		if result, err := e.handle(message.Method, message.Params); err != nil {
			e.send(map[string]any{"type": "response", "id": message.ID, "ok": false, "error": err.Error()})
		} else {
			e.answer(message.ID, result)
		}
	}
}

func (e *fakeExtension) ofType(kind string) []received {
	e.mu.Lock()
	defer e.mu.Unlock()
	return slices.DeleteFunc(slices.Clone(e.messages), func(message received) bool { return message.Type != kind })
}

func (e *fakeExtension) agents() []wire.AgentSession {
	lists := e.ofType("agents")
	if len(lists) == 0 {
		return nil
	}
	return lists[len(lists)-1].Agents
}

func (e *fakeExtension) firstRequest() received {
	e.t.Helper()
	eventually(e.t, "a request reaches the extension", func() bool { return len(e.ofType("request")) > 0 })
	return e.ofType("request")[0]
}

func (e *fakeExtension) waitUntilClosed() websocket.StatusCode {
	e.t.Helper()
	select {
	case code := <-e.closed:
		return code
	case <-time.After(patience):
		e.t.Fatal("the extension's connection stayed open")
		return 0
	}
}

func (e *fakeExtension) reload() {
	e.send(map[string]any{"type": "reloading"})
	_ = e.conn.Close(websocket.StatusNormalClosure, "")
	e.waitUntilClosed()
}

func dialExtension(t *testing.T, port int, hello wire.Hello, handle handler) (*fakeExtension, error) {
	t.Helper()
	origin := originOf(hello.Browser)
	if origin == "" {
		origin = chromeOrigin
	}
	conn, err := dial(t, port, "", origin)
	if err != nil {
		return nil, err
	}
	extension := &fakeExtension{t: t, conn: conn, hello: hello, handle: handle, closed: make(chan websocket.StatusCode, 1)}
	go extension.listen()
	extension.sayHello()
	return extension, nil
}

func connectExtension(t *testing.T, b *Bridge, hello wire.Hello, handle handler) *fakeExtension {
	t.Helper()
	extension, err := dialExtension(t, b.Status().Port, hello, handle)
	if err != nil {
		t.Fatal(err)
	}
	eventually(t, "the extension is greeted", func() bool { return len(extension.ofType("agents")) > 0 })
	return extension
}

func browsersOf(b *Bridge) []string {
	var browsers []string
	for _, hello := range b.Status().Browsers {
		browsers = append(browsers, hello.Browser)
	}
	slices.Sort(browsers)
	return browsers
}

func instancesOf(b *Bridge) []string {
	var ids []string
	for _, hello := range b.Status().Browsers {
		ids = append(ids, hello.InstanceID)
	}
	slices.Sort(ids)
	return ids
}

func waitForBrowsers(t *testing.T, b *Bridge, want ...string) {
	t.Helper()
	eventually(t, fmt.Sprintf("browsers are %v", want), func() bool { return slices.Equal(browsersOf(b), want) })
}

func waitForInstances(t *testing.T, b *Bridge, want ...string) {
	t.Helper()
	eventually(t, fmt.Sprintf("instances are %v", want), func() bool { return slices.Equal(instancesOf(b), want) })
}

func waitForRole(t *testing.T, b *Bridge, role Role, state string) {
	t.Helper()
	eventually(t, fmt.Sprintf("the role is %s and the state %s", role, state), func() bool {
		status := b.Status()
		return status.Role == role && status.State == state
	})
}

type answer struct {
	result string
	err    error
}

func request(b *Bridge, call Call) answer {
	if call.Browser == "" {
		call.Browser = "chrome"
	}
	if call.Params == nil {
		call.Params = json.RawMessage("{}")
	}
	result, err := b.Request(context.Background(), call)
	return answer{string(result), err}
}

func requestLater(b *Bridge, call Call) <-chan answer {
	answers := make(chan answer, 1)
	go func() { answers <- request(b, call) }()
	return answers
}

func (a answer) gives(t *testing.T, want string) {
	t.Helper()
	if a.err != nil || a.result != want {
		t.Errorf("got %s and error %v, want %s", a.result, a.err, want)
	}
}

func (a answer) failsWith(t *testing.T, wants ...string) {
	t.Helper()
	for _, want := range wants {
		if a.err == nil || !strings.Contains(a.err.Error(), want) {
			t.Errorf("got %s and error %v, want an error with %q", a.result, a.err, want)
		}
	}
}

func agentNamed(name string) wire.AgentInfo {
	return wire.AgentInfo{ServerVersion: "9.9.9", Client: &wire.AgentClient{Name: name, Version: "1.0"}}
}

func session(id, name string) wire.AgentInfo {
	agent := agentNamed(name)
	agent.SessionID = id
	agent.StartedAt = 1000
	agent.Project = &wire.AgentProject{Name: "shop", Path: "/work/shop"}
	return agent
}

func namesOf(agents []wire.AgentSession) []string {
	var names []string
	for _, agent := range agents {
		name := ""
		if agent.Client != nil {
			name = agent.Client.Name
		}
		names = append(names, name)
	}
	return names
}

func waitForAgents(t *testing.T, list func() []wire.AgentSession, want ...string) {
	t.Helper()
	eventually(t, fmt.Sprintf("agents are %v", want), func() bool {
		names := namesOf(list())
		slices.Sort(names)
		return slices.Equal(names, want)
	})
}

var manifest = schema.Load()
