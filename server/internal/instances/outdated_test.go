package instances

import (
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func TestMissingTool(t *testing.T) {
	for _, test := range []struct {
		hello               wire.Hello
		tool, server, wants string
	}{
		{
			wire.Hello{Browser: "chrome", Label: "Chrome", ExtensionVersion: "0.3.0"}, "chrome_tabs_update", "0.5.0",
			"The Chrome extension is version 0.3.0, older than this server (0.5.0), and does not have chrome_tabs_update. Ask the user to quit and reopen Chrome, which installs the waiting extension update.",
		},
		{
			wire.Hello{Browser: "chrome", Label: "Edge", ExtensionVersion: "0.4.1"}, "chrome_tabs_wait_for", "",
			"The Edge extension is version 0.4.1 and does not have chrome_tabs_wait_for. Ask the user to quit and reopen Edge, which installs the waiting extension update.",
		},
		{
			wire.Hello{Browser: "firefox", ExtensionVersion: "0.8.0"}, "firefox_tabs_wait_for", "0.9.0",
			"The Firefox extension is version 0.8.0, older than this server (0.9.0), and does not have firefox_tabs_wait_for. Ask the user to quit and reopen Firefox, which installs the waiting extension update.",
		},
		{
			wire.Hello{Browser: "safari", ExtensionVersion: "0.5.0"}, "safari_tabs_wait_for", "0.6.0",
			"The Safari extension is version 0.5.0, older than this server (0.6.0), and does not have safari_tabs_wait_for. Ask the user to update anybrowser from the Mac App Store.",
		},
		{
			wire.Hello{Browser: "chrome", ExtensionVersion: "0.12.0"}, "chrome_tabs_discard", "0.9.0",
			"The Chrome extension is version 0.12.0, newer than this server (0.9.0), and no longer has chrome_tabs_discard. Ask the user to restart this agent session, which starts the latest server (if anybrowser is installed as a plugin, update the plugin first), then list the tools again.",
		},
		{
			wire.Hello{Browser: "chrome", Label: "Edge", ExtensionVersion: "0.9.0"}, "chrome_reading_list_query", "0.9.0",
			"The Edge extension is version 0.9.0 and does not have chrome_reading_list_query.",
		},
		{
			wire.Hello{Browser: "safari", ExtensionVersion: "0.5.0"}, "browser_ask_user", "0.6.0",
			"The Safari extension is version 0.5.0, older than this server (0.6.0), and does not have browser_ask_user. Ask the user to update anybrowser from the Mac App Store. Ask in your own window meanwhile.",
		},
	} {
		if got := MissingTool(test.hello, test.tool, test.server); got != test.wants {
			t.Errorf("got %s", got)
		}
	}
}

func TestUnsupportedArguments(t *testing.T) {
	old := wire.Hello{Browser: "safari", ExtensionVersion: "0.8.0"}
	want := "The Safari extension is version 0.8.0, older than this server (0.9.0), and does not support openedAfter and order in safari_tabs_list. Nothing was sent to the browser. Call safari_tabs_list again without them. Ask the user to update anybrowser from the Mac App Store."
	if got := UnsupportedArguments(old, "safari_tabs_list", []string{"openedAfter", "order"}, "0.9.0"); got != want {
		t.Errorf("got  %s\nwant %s", got, want)
	}
}

func TestGapsNoteStaysShort(t *testing.T) {
	complete := wire.Hello{Browser: "chrome", ExtensionVersion: "1.0.0"}
	if note := GapsNote(complete, "1.1.0"); note != "" {
		t.Errorf("got %s", note)
	}
	complete.Services = slices.DeleteFunc(slices.Clone(schema.Load().Services), func(name string) bool { return strings.HasSuffix(name, "PageService") })
	note := GapsNote(complete, "1.1.0")
	if !regexp.MustCompile(`does not have chrome_page_\w+(, chrome_page_\w+){9} and \d+ more that browser_status lists\. Everything else works\.`).MatchString(note) {
		t.Errorf("got %s", note)
	}
}

func TestListOf(t *testing.T) {
	if got := ListOf([]string{"a", "b", "c"}); got != "a, b and c" {
		t.Errorf("got %s", got)
	}
}
