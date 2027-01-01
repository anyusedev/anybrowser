package session

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"google.golang.org/protobuf/reflect/protoreflect"

	"github.com/anyusedev/anybrowser/server/internal/bridge"
	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/schema/schematest"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func TestOffersTheGeneratedToolsUnchanged(t *testing.T) {
	agent := connect(t, newBridge(nil))
	offered := make(map[string]*mcp.Tool)
	for tool, err := range agent.Tools(t.Context(), nil) {
		if err != nil {
			t.Fatal(err)
		}
		offered[tool.Name] = tool
	}
	expected := append(append([]schema.Tool{}, schema.LoadSurface().Tools...), schema.Load().Tools...)
	if len(offered) != len(expected) {
		t.Errorf("got %d tools, want %d", len(offered), len(expected))
	}
	for _, want := range expected {
		got := offered[want.Name]
		if got == nil {
			t.Errorf("%s is missing", want.Name)
			continue
		}
		inputSchema, err := json.Marshal(got.InputSchema)
		if err != nil {
			t.Fatal(err)
		}
		wantJSON(t, string(inputSchema), string(want.InputSchema))
		annotations := schema.Annotations{
			Title: got.Annotations.Title, ReadOnlyHint: got.Annotations.ReadOnlyHint, DestructiveHint: got.Annotations.DestructiveHint,
			OpenWorldHint: got.Annotations.OpenWorldHint, IdempotentHint: got.Annotations.IdempotentHint,
		}
		if got.Description != want.Description || got.Title != want.Title || !reflect.DeepEqual(annotations, want.Annotations) {
			t.Errorf("%s differs: %+v", want.Name, got)
		}
	}
}

func TestIntroducesItself(t *testing.T) {
	agent := connect(t, newBridge(nil))
	introduced := agent.InitializeResult()
	if introduced.ServerInfo.Name != schema.Load().ServerName || introduced.ServerInfo.Version != "1.2.3" {
		t.Errorf("got %+v", introduced.ServerInfo)
	}
	if introduced.Instructions != schema.LoadSurface().Instructions || introduced.Instructions == "" {
		t.Errorf("got %s", introduced.Instructions)
	}
	if introduced.ProtocolVersion != protocolVersions[0] {
		t.Errorf("got %s", introduced.ProtocolVersion)
	}
}

func TestPrompts(t *testing.T) {
	agent := connect(t, newBridge(nil))
	textOf := func(name string, arguments map[string]string) string {
		t.Helper()
		prompt, err := agent.GetPrompt(t.Context(), &mcp.GetPromptParams{Name: name, Arguments: arguments})
		if err != nil {
			t.Fatal(err)
		}
		return prompt.Messages[0].Content.(*mcp.TextContent).Text
	}
	listed, err := agent.ListPrompts(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(listed.Prompts) != len(schema.LoadSurface().Prompts) {
		t.Errorf("got %d prompts", len(listed.Prompts))
	}
	for _, prompt := range schema.LoadSurface().Prompts {
		if got := textOf(prompt.Name, nil); got != prompt.Text {
			t.Errorf("got %s", got)
		}
		wantText(t, textOf(prompt.Name, map[string]string{prompt.Argument.Name: "my open PRs"}), "my open PRs")
	}
}

func TestForwardsCallsWithDefaults(t *testing.T) {
	fake := newBridge(always([]object{{"id": 7, "title": "<Docs> & more"}}))
	agent := connect(t, fake)
	answer := agent.succeed("chrome_plan_apply", object{"groups": []object{{"title": "Docs", "tabIds": []int{7}, "extra": 1}}})
	fake.wantLast(t, "chrome", "", "plan.apply", `{"groups":[{"title":"Docs","tabIds":[7]}],"ungroupTabIds":[],"dryRun":false}`)
	wantJSON(t, answer[0], `[{"id":7,"title":"<Docs> & more"}]`)

	agent.succeed("safari_tabs_list", object{"windowId": 2, "instance": "work"})
	fake.wantLast(t, "safari", "work", "tabs.list", `{"windowId":2}`)

	agent.succeed("firefox_tabs_group", object{"tabIds": []int{4, 5}, "title": "Docs", "instance": "home"})
	fake.wantLast(t, "firefox", "home", "tabs.group", `{"tabIds":[4,5],"title":"Docs"}`)
}

func TestFormatsResults(t *testing.T) {
	snapshot := connect(t, newBridge(always("Page: Docs\n- button \"Go\" [ref=e1]")))
	if got := snapshot.succeed("chrome_page_snapshot", object{"tabId": 1}); !reflect.DeepEqual(got, []string{"Page: Docs\n- button \"Go\" [ref=e1]"}) {
		t.Errorf("got %q", got)
	}
	screenshot := connect(t, newBridge(always(object{"data": "aGVsbG8=", "mimeType": "image/png"})))
	image, ok := screenshot.call("chrome_page_screenshot", object{"tabId": 1}).Content[0].(*mcp.ImageContent)
	if !ok || string(image.Data) != "hello" || image.MIMEType != "image/png" {
		t.Errorf("got %+v", image)
	}
	connect(t, newBridge(always("not an image"))).fail("chrome_page_screenshot", object{"tabId": 1})
}

func TestReportsFailuresAsResults(t *testing.T) {
	agent := connect(t, newBridge(alwaysFail("extension is not connected")))
	if got := agent.fail("chrome_tabs_list", nil); got != "extension is not connected" {
		t.Errorf("got %s", got)
	}
}

func TestRejectsInvalidArguments(t *testing.T) {
	fake := newBridge(nil)
	agent := connect(t, fake)
	wantText(t, agent.fail("chrome_tabs_close", object{"tabIds": []int{}}), "tabIds")
	wantText(t, agent.fail("chrome_page_click", object{}), "tabId")
	if got := agent.fail("chrome_tabs_duplicate", object{"tabId": 1, "position": "end"}); !strings.HasSuffix(got, "Unknown argument position. It takes tabId and instance.") {
		t.Errorf("got %s", got)
	}
	wantText(t, agent.fail("chrome_tabs_fold", object{"tabId": 1}), "chrome_tabs_fold not found")
	wantText(t, agent.fail("chrome_windows_create", object{"state": "sideways"}), "Invalid arguments for tool chrome_windows_create")
	if calls := fake.requested(); len(calls) != 0 {
		t.Errorf("reached the browser: %v", calls)
	}
}

func TestReportsProgressWhileWaiting(t *testing.T) {
	answer := make(chan struct{})
	fake := newBridge(func(bridge.Call, object) (any, error) {
		<-answer
		return object{"id": 1}, nil
	})
	var mu sync.Mutex
	var progress []float64
	client := mcp.NewClient(&mcp.Implementation{Name: "contract-test", Version: "0.0.1"}, &mcp.ClientOptions{
		ProgressNotificationHandler: func(_ context.Context, request *mcp.ProgressNotificationClientRequest) {
			mu.Lock()
			defer mu.Unlock()
			if progress = append(progress, request.Params.Progress); len(progress) == 2 {
				close(answer)
			}
		},
	})
	agent := join(t, startServer(fake, 10*time.Millisecond), Identity{}, client)
	params := &mcp.CallToolParams{Name: "chrome_tabs_wait_for", Arguments: object{"tabId": 1, "url": "*/done"}}
	params.SetProgressToken("wait")
	result, err := agent.CallTool(t.Context(), params)
	if err != nil {
		t.Fatal(err)
	}
	wantJSON(t, texts(result)[0], `{"id":1}`)
	fake.wantLast(t, "chrome", "", "tabs.waitFor", `{"tabId":1,"url":"*/done","timeoutMs":120000}`)
	mu.Lock()
	defer mu.Unlock()
	if !reflect.DeepEqual(progress[:2], []float64{1, 2}) {
		t.Errorf("got %v", progress)
	}
}

func TestStaysOnTheInstanceThatAnswered(t *testing.T) {
	fake := newBridge(always([]any{}), chrome("aaaa1111", "Work"))
	agent := connect(t, fake)
	if got := agent.succeed("chrome_tabs_list", nil)[0]; got != `Browser instance: "Work" (Chrome, aaaa1111)` {
		t.Errorf("got %s", got)
	}
	fake.wantLast(t, "chrome", "aaaa1111", "tabs.list", `{}`)

	fake.connect(chrome("bbbb2222", ""))
	wantText(t, agent.fail("chrome_tabs_close", object{"tabIds": []int{1}}), `this session was using, "Work" (Chrome, aaaa1111), is not connected`)
	if calls := fake.requested(); len(calls) != 1 {
		t.Errorf("got %d calls", len(calls))
	}
}

func TestAcceptsAnInstanceName(t *testing.T) {
	fake := newBridge(always([]any{}), chrome("aaaa1111", "Work"), chrome("bbbb2222", "Personal"))
	connect(t, fake).succeed("chrome_tabs_list", object{"instance": "personal"})
	fake.wantLast(t, "chrome", "bbbb2222", "tabs.list", `{}`)
}

func TestStatus(t *testing.T) {
	fake := newBridge(nil)
	agent := connect(t, fake)
	status := func() string { return agent.succeed(statusTool, nil)[0] }
	wantJSON(t, status(), `{"state":"listening","role":"host","port":17373,"browsers":[]}`)

	old := chrome("aaaa1111", "")
	old.ExtensionVersion = "0.3.0"
	fake.connect(old, chrome("bbbb2222", "Work"))
	wantJSON(t, status(), `{"state":"connected","role":"host","port":17373,"browsers":[
		{"type":"hello","protocolVersion":1,"extensionVersion":"0.3.0","userAgent":"test","browser":"chrome","instanceId":"aaaa1111","label":"Chrome","missingArguments":["browser_chat_send.buttons"],
			"notice":"The Chrome extension is version 0.3.0, which cannot install updates while it is connected to an agent. Tell the user to quit and reopen Chrome to install the latest version."},
		{"type":"hello","protocolVersion":1,"extensionVersion":"1.0.0","userAgent":"test","browser":"chrome","instanceId":"bbbb2222","label":"Chrome","name":"Work"}]}`)

	fake.mu.Lock()
	fake.status = bridge.Status{State: bridge.StateError, Port: 17373, Error: "port is busy"}
	fake.mu.Unlock()
	wantJSON(t, status(), `{"state":"error","port":17373,"error":"port is busy"}`)
}

func TestAsksForARestartOfAnExtensionThatCannotUpdateItself(t *testing.T) {
	old := chrome("aaaa1111", "")
	old.ExtensionVersion = "0.3.0"
	answer := connect(t, newBridge(always([]any{}), old)).succeed("chrome_tabs_list", nil)
	wantText(t, answer[0], "Browser instance: aaaa1111 (Chrome)\nThe Chrome extension is version 0.3.0, which cannot install updates")
}

func markNewInTabs(t *testing.T) {
	schematest.Mark(t, map[protoreflect.FullName]schema.Lifecycle{
		"anybrowser.browser.v1.TabsService.Discard":              {Since: "1.2.0"},
		"anybrowser.browser.v1.TabsServiceListRequest.discarded": {Since: "1.2.0"},
	})
}

func released(extensionVersion string) wire.Hello {
	hello := chrome("aaaa1111", "")
	hello.ExtensionVersion = extensionVersion
	return hello
}

func TestListsWhatAnExtensionLacks(t *testing.T) {
	markNewInTabs(t)
	old := released("1.1.0")
	old.Services = schema.Load().Services
	status := connect(t, newBridge(nil, old, released("1.2.3"))).succeed(statusTool, nil)[0]
	wantJSON(t, status, `{"state":"connected","role":"host","port":17373,"browsers":[
		{"type":"hello","protocolVersion":1,"extensionVersion":"1.1.0","userAgent":"test","browser":"chrome","instanceId":"aaaa1111","label":"Chrome",
			"missingTools":["chrome_tabs_discard"],"missingArguments":["chrome_tabs_list.discarded"],
			"notice":"The Chrome extension is version 1.1.0, older than this server (1.2.3). Ask the user to quit and reopen Chrome, which installs the waiting extension update."},
		{"type":"hello","protocolVersion":1,"extensionVersion":"1.2.3","userAgent":"test","browser":"chrome","instanceId":"aaaa1111","label":"Chrome"}]}`)
}

func TestTellsEachAgentOnceWhatAnExtensionLacks(t *testing.T) {
	markNewInTabs(t)
	const plain = "Browser instance: aaaa1111 (Chrome)"
	const lacking = plain + "\nThe Chrome extension is version 1.1.0, older than this server (1.2.3), and does not have chrome_tabs_discard and chrome_tabs_list.discarded. Everything else works. Ask the user to quit and reopen Chrome, which installs the waiting extension update."
	fake := newBridge(always([]any{}), released("1.1.0"))
	server := startServer(fake, 0)
	first, second := join(t, server, Identity{}, plainClient()), join(t, server, Identity{}, plainClient())
	wants := func(agent *agent, want string) {
		t.Helper()
		if got := agent.succeed("chrome_windows_list", nil)[0]; got != want {
			t.Errorf("got  %s\nwant %s", got, want)
		}
	}
	wants(first, lacking)
	wants(first, plain)
	wants(second, lacking)
	fake.connect(released("1.1.1"))
	wantText(t, first.succeed("chrome_windows_list", nil)[0], "version 1.1.1")
	fake.connect(released("1.2.0"))
	wants(first, plain)
}

func TestReportsABrowserThatIsNotReady(t *testing.T) {
	fake := &unreadyBridge{newBridge(nil)}
	agent := join(t, NewServer(Options{Bridge: fake, Version: "1.2.3"}), Identity{}, plainClient())
	for tool, arguments := range map[string]object{
		"chrome_tabs_list": nil,
		askTool:            {"browser": "chrome", "message": "Go?"},
		chatReceiveTool:    {"agentSessionId": "agent-1", "agentSessionName": "Tidy tabs"},
	} {
		if got := agent.fail(tool, arguments); got != "not ready" {
			t.Errorf("%s: got %s", tool, got)
		}
	}
}

type unreadyBridge struct{ *fakeBridge }

func (unreadyBridge) Ready(context.Context, string) error { return errors.New("not ready") }

var _ Bridge = (*bridge.Bridge)(nil)
