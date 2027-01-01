package wire

import (
	"reflect"
	"testing"
)

func TestRelayMessagesRoundTrip(t *testing.T) {
	agent := AgentInfo{ServerVersion: "1.0.0", SessionID: "1", Client: &AgentClient{Name: "agent", Version: "2"}}
	for _, message := range []RelayMessage{
		RelayAgent{agent},
		RelayRequest{Request: Request{ID: "1", Method: "tabs.list", Params: []byte(`{"text":"<&>"}`), Agent: &agent}, Browser: "safari", Instance: "abc"},
	} {
		frame, err := EncodeForHost(message)
		if err != nil {
			t.Fatal(err)
		}
		if got, ok := DecodeFromRelay(frame); !ok || !reflect.DeepEqual(got, message) {
			t.Errorf("%s became %+v", frame.Data, got)
		}
	}
}

func TestHostMessagesRoundTrip(t *testing.T) {
	failure := "No"
	hello := Hello{ProtocolVersion: 1, ExtensionVersion: "1.0.0", UserAgent: "test", Browser: "chrome", InstanceID: "abc", Services: []string{"anybrowser.browser.v1.TabsService"}}
	for _, message := range []HostMessage{
		Handover{},
		Response{ID: "1", Result: []byte(`[1]`)},
		Response{ID: "1", Error: &failure},
		Status{Extensions: []Hello{hello}, Reconnecting: []ReconnectingInstance{{Browser: "safari", WaitMs: 5}}},
	} {
		frame, err := EncodeForRelay(message)
		if err != nil {
			t.Fatal(err)
		}
		if got, ok := DecodeFromHost(frame); !ok || !reflect.DeepEqual(got, message) {
			t.Errorf("%s became %+v", frame.Data, got)
		}
	}
}

func TestReadsTheStatusOfHostsThatKnowOneBrowser(t *testing.T) {
	for source, want := range map[string]int{
		`{"type":"status","extension":null}`: 0,
		`{"type":"status","extension":{"type":"hello","protocolVersion":1,"extensionVersion":"0.1.0","userAgent":"test"}}`: 1,
	} {
		message, ok := DecodeFromHost(Frame{Data: []byte(source)})
		if !ok || len(message.(Status).Extensions) != want {
			t.Errorf("%s became %+v", source, message)
		}
	}
}

func TestIgnoresUnreadableRelayMessages(t *testing.T) {
	for _, source := range []string{
		"{not json",
		`{"type":"unknown"}`,
		`{"type":"agent"}`,
		`{"type":"request","method":"tabs.list"}`,
		`{"type":"response","id":"1"}`,
		`{"type":"status","extensions":[{"type":"hello"}]}`,
	} {
		frame := Frame{Data: []byte(source)}
		if message, ok := DecodeFromRelay(frame); ok {
			t.Errorf("read %s from a relay as %+v", source, message)
		}
		if message, ok := DecodeFromHost(frame); ok {
			t.Errorf("read %s from a host as %+v", source, message)
		}
	}
}
