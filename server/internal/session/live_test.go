package session

import (
	"slices"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/anyusedev/anybrowser/server/internal/bridge"
	"github.com/anyusedev/anybrowser/server/internal/schema"
)

var liveTools = []string{watchTool, livePollTool, liveControlTool, liveInputTool}

func connectWithViews(t *testing.T, fake *fakeBridge) *agent {
	t.Helper()
	capabilities := &mcp.ClientCapabilities{}
	capabilities.AddExtension(uiExtension, map[string]any{"mimeTypes": []any{"text/html;profile=mcp-app"}})
	client := mcp.NewClient(&mcp.Implementation{Name: "contract-test", Version: "0.0.1"}, &mcp.ClientOptions{Capabilities: capabilities})
	return join(t, startServer(fake, 0), Identity{}, client)
}

func (a *agent) offeredLiveTools() []string {
	a.t.Helper()
	listed, err := a.ListTools(a.t.Context(), nil)
	if err != nil {
		a.t.Fatal(err)
	}
	var names []string
	for _, tool := range listed.Tools {
		if slices.Contains(liveTools, tool.Name) {
			names = append(names, tool.Name)
			if tool.Meta["ui"] == nil {
				a.t.Errorf("%s has no view", tool.Name)
			}
		}
	}
	return names
}

func TestOffersTheLiveViewOnlyToAppsThatCanShowIt(t *testing.T) {
	plain := connect(t, newBridge(nil, chrome("aaaa1111", "")))
	if names := plain.offeredLiveTools(); names != nil {
		t.Errorf("offered %v", names)
	}
	wantText(t, plain.fail(liveControlTool, object{"controller": "user"}), "disabled")
	pages, err := plain.ListResources(t.Context(), nil)
	if err != nil || len(pages.Resources) != 0 {
		t.Errorf("got %v, %v", pages, err)
	}

	app := connectWithViews(t, newBridge(nil))
	if names := app.offeredLiveTools(); len(names) != len(liveTools) {
		t.Errorf("offered %v", names)
	}
	page, err := app.ReadResource(t.Context(), &mcp.ReadResourceParams{URI: schema.LoadSurface().Live.Resource.URI})
	if err != nil {
		t.Fatal(err)
	}
	if page.Contents[0].Text != schema.LiveView || page.Contents[0].MIMEType != "text/html;profile=mcp-app" || page.Contents[0].Meta["ui"] == nil {
		t.Errorf("got %s %v", page.Contents[0].MIMEType, page.Contents[0].Meta)
	}
}

func TestShowsTheTabsAgentsUse(t *testing.T) {
	update := object{"cursor": 5, "controller": "agent", "frames": []any{}, "tabs": []any{object{"id": 7, "title": "Docs", "url": "https://example.com/", "picture": "streaming"}}}
	fake := newBridge(func(bridge.Call, object) (any, error) { return update, nil }, chrome("aaaa1111", "Work"))
	app := connectWithViews(t, fake)
	shown := app.succeed(watchTool, object{"tabIds": []any{7}})
	wantText(t, shown[0], "Browser instance: \"Work\"")
	wantJSON(t, shown[1], `{"instance":"aaaa1111","controller":"agent","tabs":[{"id":7,"title":"Docs","url":"https://example.com/"}],"note":"`+liveNote+`"}`)

	polled := app.succeed(livePollTool, object{"instance": "aaaa1111", "viewer": "v1", "after": 4, "waitMs": 100})
	wantJSON(t, polled[0], mustMarshal(t, update))
	fake.wantLast(t, "chrome", "aaaa1111", liveWatchMethod, `{"viewer":"v1","after":4,"waitMs":100}`)

	app.succeed(liveInputTool, object{"instance": "aaaa1111", "tabId": 7, "events": []any{object{"type": "text", "text": "Hi"}}})
	fake.wantLast(t, "chrome", "aaaa1111", liveInputMethod, `{"tabId":7,"events":[{"type":"text","text":"Hi"}]}`)
}

func TestExplainsALiveViewThatTheBrowserCannotShow(t *testing.T) {
	wantText(t, connectWithViews(t, newBridge(always("?"), chrome("aaaa1111", ""))).fail(watchTool, nil), "unreadable answer")
	wantText(t, connectWithViews(t, newBridge(alwaysFail("No"), chrome("aaaa1111", ""))).fail(livePollTool, object{"viewer": "v"}), "No")
}
