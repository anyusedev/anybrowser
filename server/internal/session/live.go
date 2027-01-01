package session

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"slices"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/anyusedev/anybrowser/server/internal/schema"
)

const (
	watchTool         = "browser_watch"
	livePollTool      = "browser_live_poll"
	liveControlTool   = "browser_live_control"
	liveInputTool     = "browser_live_input"
	liveWatchMethod   = "live.watch"
	liveControlMethod = "live.control"
	liveInputMethod   = "live.input"
	liveBrowser       = "chrome"
	liveNote          = "The user sees the live view in this app now. Carry on; it updates by itself."
	uiExtension       = "io.modelcontextprotocol/ui"
)

type watchedTab struct {
	ID    int64  `json:"id"`
	Title string `json:"title"`
	URL   string `json:"url"`
}

type watchResult struct {
	Instance   string       `json:"instance,omitempty"`
	Controller string       `json:"controller"`
	Tabs       []watchedTab `json:"tabs"`
	Note       string       `json:"note"`
}

func offerLiveView(s *Server, offered map[string]bool) {
	handlers := map[string]toolHandler{
		watchTool:       watchBrowser,
		livePollTool:    relayToBrowser(liveWatchMethod),
		liveControlTool: relayToBrowser(liveControlMethod),
		liveInputTool:   relayToBrowser(liveInputMethod),
	}
	live := schema.LoadSurface().Live
	for _, tool := range live.Tools {
		offered[tool.Name] = true
		s.addTool(tool, handlers[tool.Name])
	}
	page := live.Resource
	s.mcp.AddResource(&mcp.Resource{URI: page.URI, Name: page.Name, Description: page.Description, MIMEType: page.MimeType, Meta: page.Meta},
		func(context.Context, *mcp.ReadResourceRequest) (*mcp.ReadResourceResult, error) {
			return &mcp.ReadResourceResult{Contents: []*mcp.ResourceContents{{URI: page.URI, MIMEType: page.MimeType, Text: schema.LiveView, Meta: page.Meta}}}, nil
		})
}

func isLiveTool(name string) bool {
	return slices.ContainsFunc(schema.LoadSurface().Live.Tools, func(tool schema.Tool) bool { return tool.Name == name })
}

func canShowViews(connection *mcp.ServerSession) bool {
	introduction := connection.InitializeParams()
	if introduction == nil || introduction.Capabilities == nil {
		return false
	}
	extension, ok := introduction.Capabilities.Extensions[uiExtension].(map[string]any)
	if !ok {
		return false
	}
	types, listed := extension["mimeTypes"].([]any)
	return !listed || slices.Contains(types, any(schema.LoadSurface().Live.Resource.MimeType))
}

func hideLiveView(next mcp.MethodHandler) mcp.MethodHandler {
	return func(ctx context.Context, method string, request mcp.Request) (mcp.Result, error) {
		connection, ok := request.GetSession().(*mcp.ServerSession)
		if !ok || canShowViews(connection) {
			return next(ctx, method, request)
		}
		if call, ok := request.(*mcp.CallToolRequest); ok && isLiveTool(call.Params.Name) {
			return failure(fmt.Errorf("Tool %s disabled", call.Params.Name)), nil
		}
		result, err := next(ctx, method, request)
		if err != nil {
			return nil, err
		}
		switch listed := result.(type) {
		case *mcp.ListToolsResult:
			listed.Tools = slices.DeleteFunc(slices.Clone(listed.Tools), func(tool *mcp.Tool) bool { return isLiveTool(tool.Name) })
		case *mcp.ListResourcesResult:
			listed.Resources = []*mcp.Resource{}
		}
		return result, nil
	}
}

func watchBrowser(ctx context.Context, call toolCall) (*mcp.CallToolResult, error) {
	instance, _ := call.arguments["instance"].(string)
	if err := call.server.options.Bridge.Ready(ctx, liveBrowser); err != nil {
		return nil, err
	}
	selected, err := call.selector.Select(liveBrowser, instance)
	if err != nil {
		return nil, err
	}
	params := map[string]any{"viewer": rand.Text(), "waitMs": 0}
	if tabIDs, given := call.arguments["tabIds"]; given {
		params["tabIds"] = tabIDs
	}
	source, err := call.session.request(ctx, liveBrowser, selected.Instance, liveWatchMethod, params)
	if err != nil {
		return nil, err
	}
	shown := watchResult{Instance: selected.Instance, Note: liveNote}
	if json.Unmarshal(source, &shown) != nil || shown.Tabs == nil {
		return nil, errors.New("The browser sent an unreadable answer to the live view.")
	}
	result, err := jsonResult(shown)
	if err == nil && selected.AnsweredBy != nil {
		result.Content = slices.Insert(result.Content, 0, textContent(call.answeredBy(*selected.AnsweredBy)))
	}
	return result, err
}

func relayToBrowser(method string) toolHandler {
	return func(ctx context.Context, call toolCall) (*mcp.CallToolResult, error) {
		instance, _ := call.arguments["instance"].(string)
		delete(call.arguments, "instance")
		answer, err := call.session.request(ctx, liveBrowser, instance, method, call.arguments)
		if err != nil {
			return nil, err
		}
		return textResult(string(answer)), nil
	}
}
