package session

import (
	"context"
	"slices"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/anyusedev/anybrowser/server/internal/availability"
	"github.com/anyusedev/anybrowser/server/internal/bridge"
	"github.com/anyusedev/anybrowser/server/internal/instances"
	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func useBrowser(tool schema.Tool) toolHandler {
	return func(ctx context.Context, call toolCall) (*mcp.CallToolResult, error) {
		result, err := runInBrowser(ctx, call, tool)
		if err != nil {
			result = failure(err)
		}
		if note := call.chat.pendingNote(ctx); note != "" {
			result.Content = append(result.Content, textContent(note))
		}
		return result, nil
	}
}

func runInBrowser(ctx context.Context, call toolCall, tool schema.Tool) (*mcp.CallToolResult, error) {
	instance, _ := call.arguments["instance"].(string)
	delete(call.arguments, "instance")
	if err := call.server.options.Bridge.Ready(ctx, tool.Browser); err != nil {
		return nil, err
	}
	selected, err := call.selector.Select(tool.Browser, instance)
	if err != nil {
		return nil, err
	}
	stop := call.reportWhileRunning(ctx)
	answer, err := call.session.request(ctx, tool.Browser, selected.Instance, tool.Method, call.arguments)
	stop()
	if err != nil {
		return nil, err
	}
	result, err := format(tool.Output, answer)
	if err != nil {
		return nil, err
	}
	if selected.AnsweredBy != nil {
		result.Content = slices.Insert(result.Content, 0, textContent(call.answeredBy(*selected.AnsweredBy)))
	}
	return result, nil
}

func (s *session) answeredBy(hello wire.Hello) string {
	lines := []string{"Browser instance: " + instances.Describe(hello), instances.UpdateNotice(hello), s.gapsNoteOnce(hello)}
	return strings.Join(slices.DeleteFunc(lines, func(line string) bool { return line == "" }), "\n")
}

func (s *session) gapsNoteOnce(hello wire.Hello) string {
	release := instanceRelease{hello.Browser, hello.InstanceID, hello.ExtensionVersion}
	if _, told := s.toldAbout.LoadOrStore(release, true); told {
		return ""
	}
	return instances.GapsNote(hello, s.server.options.Version)
}

type instanceRelease struct{ browser, instanceID, extensionVersion string }

type listedBrowser struct {
	Type string `json:"type"`
	wire.Hello
	MissingTools     []string `json:"missingTools,omitempty"`
	MissingArguments []string `json:"missingArguments,omitempty"`
	Notice           string   `json:"notice,omitempty"`
}

func describeForAgent(hello wire.Hello, serverVersion string) listedBrowser {
	gaps := availability.GapsOf(hello)
	notice := instances.StatusNotice(hello, gaps, serverVersion)
	hello.Services = nil
	return listedBrowser{"hello", hello, gaps.Tools, gaps.Arguments, notice}
}

func reportStatus(_ context.Context, call toolCall) (*mcp.CallToolResult, error) {
	status := call.server.options.Bridge.Status()
	if status.State == bridge.StateError {
		return jsonResult(struct {
			State string `json:"state"`
			Port  int    `json:"port"`
			Error string `json:"error"`
		}{status.State, status.Port, status.Error})
	}
	browsers := make([]listedBrowser, len(status.Browsers))
	for i, hello := range status.Browsers {
		browsers[i] = describeForAgent(hello, call.server.options.Version)
	}
	return jsonResult(struct {
		State    string          `json:"state"`
		Role     bridge.Role     `json:"role"`
		Port     int             `json:"port"`
		Browsers []listedBrowser `json:"browsers"`
	}{status.State, status.Role, status.Port, browsers})
}
