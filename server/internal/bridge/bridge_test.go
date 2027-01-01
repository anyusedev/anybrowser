package bridge

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func TestChecksTheOriginOfConnections(t *testing.T) {
	const firefoxID = "1b2c3d4e-0000-4000-8000-123456789abc"
	for _, test := range []struct {
		name, pinned, path, origin string
		accepted                   bool
	}{
		{"Chrome", "", "", chromeOrigin, true},
		{"Safari", "", "", safariOrigin, true},
		{"Firefox", "", "", firefoxOrigin, true},
		{"web page", "", "", "https://evil.example", false},
		{"host that looks like Firefox", "", "", "https://moz-extension.example", false},
		{"host that looks like Chrome", "", "", "https://chrome-extension.example", false},
		{"no origin", "", "", "", false},
		{"another extension than the pinned one", "expected", "", chromeOrigin, false},
		{"pinned extension", firefoxID, "", firefoxOrigin, true},
		{"longer id than the pinned one", firefoxID, "", firefoxOrigin + "-and-more", false},
		{"relay", "", "/relay", "", true},
		{"relay from a web page", "", "/relay", "https://evil.example", false},
	} {
		t.Run(test.name, func(t *testing.T) {
			b := startBridge(t, func(options *Options) { options.ExtensionID = test.pinned })
			_, err := dial(t, b.Status().Port, test.path, test.origin)
			if accepted := err == nil; accepted != test.accepted {
				t.Errorf("accepted is %t, error %v", accepted, err)
			}
			if err != nil && !strings.Contains(err.Error(), "401") {
				t.Errorf("rejected with %v", err)
			}
		})
	}
}

func TestSaysWhenNoBrowserIsConnected(t *testing.T) {
	b := startBridge(t, nil)
	request(b, Call{Method: "tabs.list"}).failsWith(t, "not connected in chrome", manifest.ChromeWebStoreURL)
	for _, browser := range []string{"safari", "firefox"} {
		got := request(b, Call{Browser: browser, Method: "tabs.list"})
		got.failsWith(t, "not connected in "+browser)
		if !strings.HasSuffix(got.err.Error(), "within ~30 seconds.") {
			t.Errorf("got %v", got.err)
		}
	}
}

func TestRoundTripsRequestsAndErrors(t *testing.T) {
	b := startBridge(t, nil)
	connectExtension(t, b, chrome(), echo)
	request(b, Call{Method: "tabs.list", Params: json.RawMessage(`{"windowId":1}`)}).gives(t, `{"method":"tabs.list","params":{"windowId":1}}`)
	request(b, Call{Method: "boom"}).failsWith(t, "kaboom")
}

func TestReadsLargeAnswers(t *testing.T) {
	b := startBridge(t, nil)
	large := strings.Repeat("x", 5<<20)
	connectExtension(t, b, chrome(), always(large))
	request(b, Call{Method: "tabs.list"}).gives(t, `"`+large+`"`)
}

func TestTagsRequestsWithTheirAgent(t *testing.T) {
	host := startBridge(t, nil)
	extension := connectExtension(t, host, chrome(), always(nil))
	other := joinBridge(t, host, nil)
	waitForRole(t, other, RoleRelay, StateConnected)
	first, second := agentNamed("host-agent"), agentNamed("relay-agent")
	request(host, Call{Method: "tabs.list", Agent: &first}).gives(t, "null")
	request(other, Call{Method: "tabs.list", Agent: &second}).gives(t, "null")
	request(other, Call{Method: "tabs.list"}).gives(t, "null")
	requests := extension.ofType("request")
	if len(requests) != 3 || requests[0].Agent.Client.Name != "host-agent" || requests[1].Agent.Client.Name != "relay-agent" || requests[2].Agent != nil {
		t.Errorf("got %+v", requests)
	}
}

func TestTimesOut(t *testing.T) {
	b := startBridge(t, func(options *Options) { options.Timing.Request = 50 * time.Millisecond })
	extension := connectExtension(t, b, chrome(), nil)
	request(b, Call{Method: "tabs.list"}).failsWith(t, "Browser did not answer tabs.list within 0.05s")
	waiting := requestLater(b, Call{Method: "tabs.waitFor", Params: json.RawMessage(`{"tabId":1,"url":"*","timeoutMs":100}`)})
	eventually(t, "the second request arrives", func() bool { return len(extension.ofType("request")) == 2 })
	time.Sleep(150 * time.Millisecond)
	extension.answer(extension.ofType("request")[1].ID, "matched")
	(<-waiting).gives(t, `"matched"`)
}

func TestStopsWaitingWhenTheCallerLeaves(t *testing.T) {
	b := startBridge(t, nil)
	extension := connectExtension(t, b, chrome(), nil)
	ctx, cancel := context.WithCancel(t.Context())
	go func() {
		extension.firstRequest()
		cancel()
	}()
	if _, err := b.Request(ctx, Call{Browser: "chrome", Method: "tabs.list"}); !errors.Is(err, context.Canceled) {
		t.Errorf("got %v", err)
	}
	if b.isBusy(nil) {
		t.Error("the request is still pending")
	}
}

func TestExplainsToolsTheExtensionLacks(t *testing.T) {
	lacking := func(method string, _ json.RawMessage) (any, error) {
		return nil, errors.New("Unknown method: " + method)
	}
	host := startBridge(t, func(options *Options) { options.Version = "0.5.0" })
	connectExtension(t, host, chrome(), lacking)
	connectExtension(t, host, wire.Hello{Browser: "firefox", Label: "Firefox"}, lacking)
	other := joinBridge(t, host, nil)
	waitForRole(t, other, RoleRelay, StateConnected)
	for _, b := range []*Bridge{host, other} {
		request(b, Call{Method: "tabs.update"}).failsWith(t,
			"The Chrome extension is version 0.1.0, older than this server (0.5.0), and does not have chrome_tabs_update. Ask the user to quit and reopen Chrome, which installs the waiting extension update.")
		request(b, Call{Browser: "firefox", Method: "tabs.waitFor"}).failsWith(t, "does not have firefox_tabs_wait_for. Ask the user to quit and reopen Firefox")
		request(b, Call{Method: "other.thing"}).failsWith(t, "Unknown method: other.thing")
	}
}

func TestReportsAPortHeldByAnotherProgram(t *testing.T) {
	blocker := httptest.NewServer(http.NotFoundHandler())
	defer blocker.Close()
	b := New(Options{Port: blocker.Listener.Addr().(*net.TCPAddr).Port, Timing: DefaultTiming()})
	defer b.Stop()
	_, err := b.Start()
	if err == nil || !strings.Contains(err.Error(), "already in use") {
		t.Errorf("got %v", err)
	}
	if status := b.Status(); status.State != StateError || !strings.Contains(status.Error, "already in use") {
		t.Errorf("got %+v", status)
	}
	request(b, Call{Method: "tabs.list"}).failsWith(t, "already in use")
}

func TestRefusesAnotherProtocolVersion(t *testing.T) {
	b := startBridge(t, nil)
	conn, err := dial(t, b.Status().Port, "", chromeOrigin)
	if err != nil {
		t.Fatal(err)
	}
	extension := &fakeExtension{t: t, conn: conn, closed: make(chan websocket.StatusCode, 1)}
	go extension.listen()
	extension.send(map[string]any{"type": "hello", "protocolVersion": 2, "extensionVersion": "9.0.0", "userAgent": "test"})
	if code := extension.waitUntilClosed(); code != protocolMismatchCloseCode {
		t.Errorf("closed with %d", code)
	}
	waitForBrowsers(t, b)
}

func TestKeepsBrowsersApart(t *testing.T) {
	b := startBridge(t, nil)
	tell := func(browser string) handler {
		return func(method string, _ json.RawMessage) (any, error) { return browser + ":" + method, nil }
	}
	oldChrome := connectExtension(t, b, wire.Hello{}, tell("old chrome"))
	safari := connectExtension(t, b, wire.Hello{Browser: "safari"}, tell("safari"))
	connectExtension(t, b, wire.Hello{Browser: "firefox"}, tell("firefox"))
	waitForBrowsers(t, b, "chrome", "firefox", "safari")
	other := joinBridge(t, b, nil)
	waitForBrowsers(t, other, "chrome", "firefox", "safari")
	for _, agent := range []*Bridge{b, other} {
		request(agent, Call{Method: "tabs.list"}).gives(t, `"old chrome:tabs.list"`)
		request(agent, Call{Browser: "safari", Method: "tabs.list"}).gives(t, `"safari:tabs.list"`)
		request(agent, Call{Browser: "firefox", Method: "tabs.group"}).gives(t, `"firefox:tabs.group"`)
	}

	connectExtension(t, b, chrome(), tell("chrome"))
	if code := oldChrome.waitUntilClosed(); int(code) != manifest.ReplacedCloseCode {
		t.Errorf("closed with %d", code)
	}
	request(b, Call{Method: "tabs.list"}).gives(t, `"chrome:tabs.list"`)
	_ = safari.conn.Close(websocket.StatusNormalClosure, "")
	waitForBrowsers(t, b, "chrome", "firefox")
	waitForBrowsers(t, other, "chrome", "firefox")
	for _, agent := range []*Bridge{b, other} {
		request(agent, Call{Browser: "safari", Method: "tabs.list"}).failsWith(t, "not connected in safari")
		request(agent, Call{Method: "tabs.list"}).gives(t, `"chrome:tabs.list"`)
	}
}

func TestKeepsInstancesApart(t *testing.T) {
	b := startBridge(t, nil)
	personal := connectExtension(t, b, named("aaaa1111", "Chrome", ""), always("personal"))
	request(b, Call{Method: "tabs.list"}).gives(t, `"personal"`)
	connectExtension(t, b, named("bbbb2222", "Edge", ""), always("edge"))
	other := joinBridge(t, b, nil)
	waitForInstances(t, other, "aaaa1111", "bbbb2222")
	for _, agent := range []*Bridge{b, other} {
		request(agent, Call{Method: "tabs.list", Instance: "aaaa1111"}).gives(t, `"personal"`)
		request(agent, Call{Method: "tabs.list", Instance: "bbbb2222"}).gives(t, `"edge"`)
		request(agent, Call{Method: "tabs.list", Instance: "cccc3333"}).failsWith(t, `No chrome instance "cccc3333" is connected. Connected instances: aaaa1111 (Chrome), bbbb2222 (Edge).`)
		request(agent, Call{Method: "tabs.list"}).failsWith(t, "aaaa1111 (Chrome), bbbb2222 (Edge). Pass instance to choose one.", "browser_identify_instances")
	}

	personal.hello.Name = "Work"
	personal.sayHello()
	eventually(t, "the new name arrives", func() bool { return b.Status().Browsers[0].Name == "Work" })
	request(b, Call{Method: "tabs.list"}).failsWith(t, `"Work" (Chrome, aaaa1111), bbbb2222 (Edge)`)

	connectExtension(t, b, named("aaaa1111", "Chrome", "Work"), always("personal again"))
	personal.waitUntilClosed()
	waitForInstances(t, b, "aaaa1111", "bbbb2222")
	request(b, Call{Method: "tabs.list", Instance: "aaaa1111"}).gives(t, `"personal again"`)
}

func TestSurvivesABrokenFrame(t *testing.T) {
	b := startBridge(t, nil)
	conn, err := net.Dial("tcp", b.address())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_, _ = conn.Write([]byte("GET / HTTP/1.1\r\nHost: localhost\r\nOrigin: " + chromeOrigin + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n"))
	_, _ = conn.Write([]byte{0x8f, 0x80, 0, 0, 0, 0})
	_ = conn.SetReadDeadline(time.Now().Add(patience))
	for buffer := make([]byte, 1024); err == nil; {
		_, err = conn.Read(buffer)
	}
	if errors.Is(err, context.DeadlineExceeded) || strings.Contains(err.Error(), "timeout") {
		t.Errorf("the connection stayed open: %v", err)
	}
	connectExtension(t, b, chrome(), always("still working"))
	request(b, Call{Method: "tabs.list"}).gives(t, `"still working"`)
}

func TestStopFailsOpenRequests(t *testing.T) {
	b := startBridge(t, nil)
	extension := connectExtension(t, b, chrome(), nil)
	call := requestLater(b, Call{Method: "tabs.list"})
	extension.firstRequest()
	b.Stop()
	(<-call).failsWith(t, "Bridge stopped")
	request(b, Call{Method: "tabs.list"}).failsWith(t, "Bridge stopped")
}
