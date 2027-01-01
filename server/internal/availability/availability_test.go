package availability

import (
	"slices"
	"testing"

	"google.golang.org/protobuf/reflect/protoreflect"

	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/schema/schematest"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func markChanges(t *testing.T) {
	schematest.Mark(t, map[protoreflect.FullName]schema.Lifecycle{
		"anybrowser.browser.v1.TabsService.Discard":              {Since: "1.2.0"},
		"anybrowser.browser.v1.TabsService.Duplicate":            {RemovedIn: "1.5.0"},
		"anybrowser.browser.v1.TabsServiceListRequest.discarded": {Since: "1.2.0"},
		"anybrowser.browser.v1.TabsServiceListRequest.audible":   {RemovedIn: "1.5.0"},
		"anybrowser.browser.v1.GROUP_COLOR_ORANGE":               {Since: "1.2.0"},
		"anybrowser.browser.v1.AskService.Show":                  {Since: "1.2.0"},
	})
}

func extension(browser, version string) wire.Hello {
	return wire.Hello{Browser: browser, ExtensionVersion: version}
}

func TestGapsOf(t *testing.T) {
	markChanges(t)
	withoutPlans := extension("chrome", "1.2.0")
	withoutPlans.Services = slices.DeleteFunc(slices.Clone(schema.Load().Services), func(name string) bool { return name == "anybrowser.browser.v1.PlanService" })
	before := Gaps{[]string{"chrome_tabs_discard", "browser_ask_user"}, []string{"chrome_tabs_list.discarded"}}
	for _, test := range []struct {
		name  string
		hello wire.Hello
		want  Gaps
	}{
		{"has everything", extension("chrome", "1.2.0"), Gaps{}},
		{"came before", extension("chrome", "1.1.9"), before},
		{"dropped something", extension("chrome", "1.5.0"), Gaps{[]string{"chrome_tabs_duplicate"}, []string{"chrome_tabs_list.audible"}}},
		{"Safari", extension("safari", "1.1.0"), Gaps{Tools: []string{"browser_ask_user"}}},
		{"Firefox", extension("firefox", "1.1.0"), Gaps{[]string{"firefox_tabs_discard", "browser_ask_user"}, []string{"firefox_tabs_list.discarded"}}},
		{"unknown browser", extension("opera", "1.0.0"), Gaps{}},
		{"before the typed API", extension("chrome", "0.7.0"), Gaps{before.Tools, append(before.Arguments, "browser_chat_send.buttons")}},
		{"lists its services", withoutPlans, Gaps{Tools: []string{"chrome_plan_apply", "chrome_plan_undo"}}},
		{"unreadable version", extension("chrome", "next"), Gaps{}},
	} {
		got := GapsOf(test.hello)
		if !slices.Equal(got.Tools, test.want.Tools) || !slices.Equal(got.Arguments, test.want.Arguments) {
			t.Errorf("%s: got %v, want %v", test.name, got, test.want)
		}
	}
}

func TestNamesChatButtonsButNotWhatTheServerAdds(t *testing.T) {
	schematest.Mark(t, map[protoreflect.FullName]schema.Lifecycle{
		"anybrowser.browser.v1.ChatServiceSendRequest.buttons": {Since: "1.2.0"},
		"anybrowser.browser.v1.ChatServiceSendRequest.after":   {Since: "1.2.0"},
	})
	if got := GapsOf(extension("chrome", "1.1.0")).Arguments; !slices.Equal(got, []string{"browser_chat_send.buttons"}) {
		t.Errorf("got %v for Chrome", got)
	}
	if got := GapsOf(extension("firefox", "1.1.0")).Arguments; len(got) > 0 {
		t.Errorf("got %v for Firefox", got)
	}
}

func TestUnsupportedArguments(t *testing.T) {
	markChanges(t)
	for _, test := range []struct {
		version, method, params string
		want                    []string
	}{
		{"1.1.0", "tabs.list", `{"discarded":false,"pinned":true}`, []string{"discarded"}},
		{"1.5.0", "tabs.list", `{"discarded":false,"audible":true}`, []string{"audible"}},
		{"1.2.0", "tabs.list", `{"discarded":false,"audible":true}`, nil},
		{"1.1.0", "tabs.list", `{"pinned":true,"discarded":null}`, nil},
		{"1.1.0", "tabs.list", ``, nil},
		{"1.1.0", "tabs.group", `{"tabIds":[1],"color":"orange"}`, []string{`color "orange"`}},
		{"1.1.0", "tabs.group", `{"tabIds":[1],"color":"blue"}`, nil},
		{"1.1.0", "plan.apply", `{"groups":[{"title":"A","tabIds":[1],"color":"orange"},{"title":"B","tabIds":[2],"color":"orange"}]}`, []string{`groups.color "orange"`}},
		{"1.1.0", "tabs.fold", `{"tabId":1}`, nil},
	} {
		if got := UnsupportedArguments(extension("chrome", test.version), test.method, []byte(test.params)); !slices.Equal(got, test.want) {
			t.Errorf("%s %s from %s: got %q, want %q", test.method, test.params, test.version, got, test.want)
		}
	}
}

func TestToolName(t *testing.T) {
	for _, test := range []struct{ browser, method, want string }{
		{"firefox", "tabs.waitFor", "firefox_tabs_wait_for"},
		{"chrome", "ask.wait", "browser_ask_user"},
		{"opera", "tabs.list", "tabs.list"},
		{"chrome", "custom.method", "custom.method"},
	} {
		if got := ToolName(test.browser, test.method); got != test.want {
			t.Errorf("got %s, want %s", got, test.want)
		}
	}
}
