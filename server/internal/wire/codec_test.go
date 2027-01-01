package wire

import (
	"encoding/json"
	"strings"
	"testing"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/types/dynamicpb"

	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/schema/schematest"
)

func chromeCodec(t *testing.T) *protobufCodec {
	t.Helper()
	codec := newProtobufCodec()
	codec.offered = setOf(loadFixtures(t).Services)
	return codec
}

func answer(t *testing.T, id string, payload []byte) Frame {
	t.Helper()
	envelope := dynamicpb.NewMessage(schema.Message(extensionMessageName))
	response := envelope.Mutable(field(envelope, "response")).Message()
	response.Set(field(response, "id"), protoreflect.ValueOfString(id))
	response.Set(field(response, "payload"), protoreflect.ValueOfBytes(payload))
	data, err := proto.Marshal(envelope)
	if err != nil {
		t.Fatal(err)
	}
	return Frame{Data: data, Binary: true}
}

func TestIgnoresUnreadableFrames(t *testing.T) {
	frames := []Frame{
		{Data: []byte("{not json")},
		{Data: []byte(`{"type":"unknown"}`)},
		{Data: []byte(`{"type":"hello","browser":"chrome"}`)},
		{Data: []byte(`{"type":"response","id":"1"}`)},
		{Data: []byte(`{"type":"response","id":"1","ok":false}`)},
		{Data: []byte{255, 255}, Binary: true},
		{Binary: true},
	}
	for _, subprotocol := range []string{schema.Load().ProtobufSubprotocol, schema.Load().JSONSubprotocol, ""} {
		for _, frame := range frames {
			if message, ok := NewCodec(subprotocol).Decode(frame); ok {
				t.Errorf("%q read %q as %+v", subprotocol, frame.Data, message)
			}
		}
	}
}

func TestCarriesResults(t *testing.T) {
	codec := chromeCodec(t)
	if _, err := codec.Encode(Request{ID: "1", Method: "windows.list"}); err != nil {
		t.Fatal(err)
	}
	message, ok := codec.Decode(answer(t, "1", nil))
	if response, isResponse := message.(Response); !ok || !isResponse || string(response.Result) != "[]" {
		t.Errorf("got %+v", message)
	}
	if message, ok := codec.Decode(answer(t, "1", nil)); ok {
		t.Errorf("read a second answer as %+v", message)
	}
}

func TestCarriesJSONResults(t *testing.T) {
	for given, want := range map[string]string{
		`{"type":"response","id":"1","ok":true,"result":{"value":null}}`: `{"value":null}`,
		`{"type":"response","id":"1","ok":true}`:                         "null",
	} {
		message, ok := jsonCodec{}.Decode(Frame{Data: []byte(given)})
		if response, isResponse := message.(Response); !ok || !isResponse || string(response.Result) != want {
			t.Errorf("read %s as %+v", given, message)
		}
	}
}

func TestReportsResultsThatCannotBeRead(t *testing.T) {
	codec := chromeCodec(t)
	if _, err := codec.Encode(Request{ID: "1", Method: "tabs.list"}); err != nil {
		t.Fatal(err)
	}
	message, _ := codec.Decode(answer(t, "1", []byte{255}))
	response, ok := message.(Response)
	if !ok || response.Error == nil || *response.Error != "The browser's answer to tabs.list could not be read." {
		t.Errorf("got %+v", message)
	}
}

func TestRefusesMethodsTheBrowserDidNotOffer(t *testing.T) {
	codec := newProtobufCodec()
	codec.offered = map[string]bool{"anybrowser.browser.v1.TabsService": true}
	if _, err := codec.Encode(Request{ID: "1", Method: "tabs.list"}); err != nil {
		t.Error(err)
	}
	if _, err := codec.Encode(Request{ID: "2", Method: "tabGroups.list"}); err == nil || err.Error() != "Unknown method: tabGroups.list" {
		t.Errorf("got %v", err)
	}
}

func TestCallsTheServiceOfTheBrowser(t *testing.T) {
	for _, browser := range []string{"chrome", "firefox"} {
		service := "anybrowser." + browser + ".v1.HistoryService"
		if rpc := FindRPC("history.search", map[string]bool{service: true}); rpc == nil || rpc.Name != service+"/Search" {
			t.Errorf("%s: got %+v", browser, rpc)
		}
	}
}

func TestEncodeParams(t *testing.T) {
	services := setOf(schema.Load().Services)
	for _, test := range []struct{ method, params, failure string }{
		{"tabs.list", ``, ""},
		{"tabs.list", `null`, ""},
		{"tabs.list", `{"url":"*://a.example/*","unknown":1}`, ""},
		{"tabs.duplicate", `{"tabId":1.0}`, ""},
		{"tabs.duplicate", `{"tabId":"one"}`, "tabId"},
		{"tabs.duplicate", `{"tabId":1.5}`, "whole number"},
		{"tabs.duplicate", `{"tabId":99999999999}`, "out of range"},
		{"tabs.duplicate", `[1]`, "needs an object"},
		{"tabs.update", `{"tabId":1,"pinned":"yes"}`, "pinned"},
		{"cdp.send", `{"tabId":1,"method":"Page.reload","params":[]}`, "params"},
	} {
		_, err := FindRPC(test.method, services).EncodeParams(json.RawMessage(test.params))
		if test.failure == "" && err != nil || test.failure != "" && (err == nil || !strings.Contains(err.Error(), test.failure)) {
			t.Errorf("%s %s: got %v, want %q", test.method, test.params, err, test.failure)
		}
	}
}

func TestKeepsFieldOrderAndPlainText(t *testing.T) {
	rpc := FindRPC("topSites.get", setOf([]string{"anybrowser.chrome.v1.TopSitesService"}))
	message, err := messageFromJSON(rpc.output, map[string]any{"sites": []any{map[string]any{"title": "A & <b>", "url": "https://example.com/?a=1&b=2"}}})
	if err != nil {
		t.Fatal(err)
	}
	payload, err := proto.Marshal(message.Interface())
	if err != nil {
		t.Fatal(err)
	}
	result, err := rpc.DecodeResult(payload, "")
	if want := `[{"url":"https://example.com/?a=1&b=2","title":"A & <b>"}]`; err != nil || string(result) != want {
		t.Errorf("got %s, %v; want %s", result, err, want)
	}
}

func TestMethodOf(t *testing.T) {
	for name, want := range map[string]string{
		"anybrowser.browser.v9.TabsService/List":           "tabs.list",
		"anybrowser.chrome.v1.DebuggerService/SendCommand": "cdp.send",
		"": ".",
	} {
		if got := MethodOf(name); got != want {
			t.Errorf("%q: got %q, want %q", name, got, want)
		}
	}
}

func TestLeavesOutResultFieldsTheExtensionCannotSend(t *testing.T) {
	schematest.Mark(t, map[protoreflect.FullName]schema.Lifecycle{
		"anybrowser.browser.v1.TabsServiceCloseResponse.closed": {Since: "1.2.0"},
		"anybrowser.browser.v1.TabsServiceListResponse.tabs":    {Since: "1.2.0"},
	})
	services := setOf(schema.Load().Services)
	for _, test := range []struct{ method, version, result string }{
		{"tabs.close", "1.1.0", `{}`},
		{"tabs.close", "1.2.0", `{"closed":[]}`},
		{"tabs.list", "1.1.0", `null`},
		{"tabs.list", "1.2.0", `[]`},
	} {
		if got, err := FindRPC(test.method, services).DecodeResult(nil, test.version); err != nil || string(got) != test.result {
			t.Errorf("%s from %s: got %s, %v; want %s", test.method, test.version, got, err, test.result)
		}
	}
}
