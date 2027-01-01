package instances

import (
	"testing"

	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func TestDescribe(t *testing.T) {
	for want, hello := range map[string]wire.Hello{
		`"Work" (Chrome, aaaa1111)`: {Browser: "chrome", Label: "Chrome", InstanceID: "aaaa1111", Name: "Work"},
		"cccc3333 (Edge)":           {Browser: "chrome", Label: "Edge", InstanceID: "cccc3333"},
		"unknown (chrome)":          {Browser: "chrome"},
	} {
		if got := Describe(hello); got != want {
			t.Errorf("got %s, want %s", got, want)
		}
	}
}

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
	} {
		if got := MissingTool(test.hello, test.tool, test.server); got != test.wants {
			t.Errorf("got %s", got)
		}
	}
}
