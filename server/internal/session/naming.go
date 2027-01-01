package session

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/anyusedev/anybrowser/server/internal/instances"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

const (
	setNameMethod   = "instance.setName"
	maxTitleLength  = 80
	nameSyncTimeout = 3 * time.Second
	nameSyncPoll    = 50 * time.Millisecond
)

type listedTab struct {
	WindowID     *float64 `json:"windowId"`
	Title        string   `json:"title"`
	URL          string   `json:"url"`
	Active       bool     `json:"active"`
	LastAccessed float64  `json:"lastAccessed"`
}

type sampleTab struct {
	Title string `json:"title"`
	Site  string `json:"site"`
}

type instanceSample struct {
	Browser    string      `json:"browser"`
	Label      string      `json:"label"`
	InstanceID *string     `json:"instanceId"`
	Name       *string     `json:"name"`
	Windows    *int        `json:"windows,omitempty"`
	Tabs       *int        `json:"tabs,omitempty"`
	SampleTabs []sampleTab `json:"sampleTabs,omitzero"`
	Error      string      `json:"error,omitempty"`
}

func orNull(text string) *string {
	if text == "" {
		return nil
	}
	return &text
}

func siteOf(address string) string {
	parsed, err := url.Parse(address)
	if err != nil {
		return ""
	}
	return cmp.Or(strings.ToLower(parsed.Hostname()), parsed.Scheme)
}

func isWebPage(tab listedTab) bool {
	return strings.HasPrefix(tab.URL, "http:") || strings.HasPrefix(tab.URL, "https:")
}

func firstTrue(a, b bool) int {
	switch {
	case a == b:
		return 0
	case a:
		return -1
	}
	return 1
}

func sampleTabs(tabs []listedTab, size int) []sampleTab {
	ranked := slices.Clone(tabs)
	slices.SortStableFunc(ranked, func(a, b listedTab) int {
		return cmp.Or(firstTrue(isWebPage(a), isWebPage(b)), firstTrue(a.Active, b.Active), cmp.Compare(b.LastAccessed, a.LastAccessed))
	})
	samples := make([]sampleTab, 0, size)
	for _, tab := range ranked[:min(size, len(ranked))] {
		title := []rune(tab.Title)
		samples = append(samples, sampleTab{string(title[:min(maxTitleLength, len(title))]), siteOf(tab.URL)})
	}
	return samples
}

func identifyInstances(ctx context.Context, call toolCall) (*mcp.CallToolResult, error) {
	arguments, err := decode[struct {
		Browser    string `json:"browser"`
		SampleSize int    `json:"sampleSize"`
	}](call.arguments)
	if err != nil {
		return nil, err
	}
	hellos := call.server.connected()
	if arguments.Browser != "" {
		hellos = slices.DeleteFunc(hellos, func(hello wire.Hello) bool { return hello.Browser != arguments.Browser })
	}
	samples := make([]instanceSample, len(hellos))
	var identifying sync.WaitGroup
	for i, hello := range hellos {
		identifying.Go(func() { samples[i] = call.identify(ctx, hello, arguments.SampleSize) })
	}
	identifying.Wait()
	note := ""
	if len(samples) == 0 {
		note = fmt.Sprintf("No browser is connected. Call %s and ask the user to open their browser.", statusTool)
	}
	return jsonResult(struct {
		Instances []instanceSample `json:"instances"`
		Note      string           `json:"note,omitempty"`
	}{samples, note})
}

func (s *session) identify(ctx context.Context, hello wire.Hello, size int) instanceSample {
	sample := instanceSample{Browser: hello.Browser, Label: cmp.Or(hello.Label, hello.Browser), InstanceID: orNull(hello.InstanceID), Name: orNull(hello.Name)}
	if hello.InstanceID == "" {
		sample.Error = "This browser runs an older extension without an instance id. Ask the user to update it."
		return sample
	}
	var tabs []listedTab
	answer, err := s.request(ctx, hello.Browser, hello.InstanceID, "tabs.list", struct{}{})
	if err == nil {
		err = json.Unmarshal(answer, &tabs)
	}
	if err != nil {
		sample.Error = err.Error()
		return sample
	}
	windows := make(map[float64]bool)
	for _, tab := range tabs {
		if tab.WindowID != nil {
			windows[*tab.WindowID] = true
		}
	}
	windowCount, tabCount := len(windows), len(tabs)
	sample.Windows, sample.Tabs, sample.SampleTabs = &windowCount, &tabCount, sampleTabs(tabs, size)
	return sample
}

func nameInstance(ctx context.Context, call toolCall) (*mcp.CallToolResult, error) {
	arguments, err := decode[struct {
		Browser  string `json:"browser"`
		Instance string `json:"instance"`
		Name     string `json:"name"`
	}](call.arguments)
	if err != nil {
		return nil, err
	}
	found, err := instances.Find(call.server.connected(), arguments.Browser, arguments.Instance)
	if err != nil {
		return nil, err
	}
	instanceID := arguments.Instance
	if found != nil {
		instanceID = found.InstanceID
	}
	answer, err := call.session.request(ctx, arguments.Browser, instanceID, setNameMethod, map[string]string{"name": arguments.Name})
	if err != nil {
		return nil, err
	}
	var saved struct {
		Name *string `json:"name"`
	}
	if json.Unmarshal(answer, &saved) != nil {
		return nil, errors.New("The browser did not confirm the name.")
	}
	note := ""
	if !call.server.waitForName(ctx, instanceID, saved.Name) {
		note = "Saved; it may take a few seconds to appear in other tools."
	}
	return jsonResult(struct {
		Browser    string  `json:"browser"`
		InstanceID string  `json:"instanceId"`
		Name       *string `json:"name"`
		Note       string  `json:"note,omitempty"`
	}{arguments.Browser, instanceID, saved.Name, note})
}

func (s *Server) waitForName(ctx context.Context, instanceID string, name *string) bool {
	want := ""
	if name != nil {
		want = *name
	}
	deadline := time.Now().Add(nameSyncTimeout)
	for {
		for _, hello := range s.connected() {
			if hello.InstanceID == instanceID && hello.Name == want {
				return true
			}
		}
		if time.Now().After(deadline) || ctx.Err() != nil {
			return false
		}
		time.Sleep(nameSyncPoll)
	}
}
