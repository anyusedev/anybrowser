package bridge

import (
	"encoding/json"
	"errors"
	"testing"

	"google.golang.org/protobuf/reflect/protoreflect"

	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/schema/schematest"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func lacking(method string, _ json.RawMessage) (any, error) {
	return nil, errors.New("Unknown method: " + method)
}

func markListArguments(t *testing.T) {
	schematest.Mark(t, map[protoreflect.FullName]schema.Lifecycle{
		"anybrowser.browser.v1.TabsServiceListRequest.discarded": {Since: "1.2.0"},
		"anybrowser.browser.v1.TabsServiceListRequest.audible":   {RemovedIn: "1.5.0"},
	})
}

func TestSuggestsWhatToDoWithoutASharedTool(t *testing.T) {
	b := startBridge(t, func(options *Options) { options.Version = "0.5.0" })
	connectExtension(t, b, chrome(), lacking)
	const update = "Ask the user to quit and reopen Chrome, which installs the waiting extension update. "
	for method, explained := range map[string]string{
		"ask.show":         "does not have browser_ask_user. " + update + "Ask in your own window meanwhile.",
		"chat.send":        "does not have browser_chat_send. " + update + "Continue in your own window meanwhile.",
		"instance.setName": "They can also name the profile on the extension setup page.",
	} {
		request(b, Call{Method: method}).failsWith(t, explained)
	}
}

func TestRefusesAnArgumentTheExtensionIsTooOldFor(t *testing.T) {
	markListArguments(t)
	host := startBridge(t, versioned("1.3.0"))
	extension := connectExtension(t, host, wire.Hello{Browser: "chrome", ExtensionVersion: "1.1.0"}, always(nil))
	relay := joinBridge(t, host, versioned("1.3.0"))
	waitForRole(t, relay, RoleRelay, StateConnected)
	agent := session("only-session", "claude-code")
	host.SetAgents([]wire.AgentInfo{agent})
	for _, b := range []*Bridge{host, relay} {
		request(b, Call{Method: "tabs.list", Params: []byte(`{"discarded":true,"active":true}`), Agent: &agent}).failsWith(t,
			"The Chrome extension is version 1.1.0, older than this server (1.3.0), and does not support discarded in chrome_tabs_list. Nothing was sent to the browser. Call chrome_tabs_list again without it. Ask the user to quit and reopen Chrome, which installs the waiting extension update.")
	}
	if activity := host.Agents()[0].Activity; activity != nil || len(extension.ofType("request")) > 0 {
		t.Errorf("got %+v and %v", activity, extension.ofType("request"))
	}
	for _, b := range []*Bridge{host, relay} {
		request(b, Call{Method: "tabs.list", Params: []byte(`{"active":true}`)}).gives(t, "null")
	}
}

func TestRefusesAnArgumentANewerExtensionDropped(t *testing.T) {
	markListArguments(t)
	b := startBridge(t, versioned("1.3.0"))
	connectTyped(t, b, "chrome", "1.5.0")
	request(b, Call{Method: "tabs.list", Params: []byte(`{"audible":true}`)}).failsWith(t,
		"The Chrome extension is version 1.5.0, newer than this server (1.3.0), and no longer supports audible in chrome_tabs_list. Nothing was sent to the browser. Call chrome_tabs_list again without it. Ask the user to restart this agent session, which starts the latest server (if anybrowser is installed as a plugin, update the plugin first), then list the tools again.")
}

func TestExplainsAToolANewerExtensionDropped(t *testing.T) {
	b := startBridge(t, versioned("1.3.0"))
	connectExtension(t, b, wire.Hello{Browser: "chrome", ExtensionVersion: "1.5.0"}, lacking)
	request(b, Call{Method: "tabs.discard", Params: []byte(`{"tabIds":[1]}`)}).failsWith(t,
		"The Chrome extension is version 1.5.0, newer than this server (1.3.0), and no longer has chrome_tabs_discard. Ask the user to restart this agent session, which starts the latest server (if anybrowser is installed as a plugin, update the plugin first), then list the tools again.")
}
