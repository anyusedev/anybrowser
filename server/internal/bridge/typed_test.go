package bridge

import (
	"context"
	"testing"

	"github.com/coder/websocket"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/types/dynamicpb"

	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

func build(t *testing.T, descriptor protoreflect.MessageDescriptor, source string) *dynamicpb.Message {
	t.Helper()
	message := dynamicpb.NewMessage(descriptor)
	if err := protojson.Unmarshal([]byte(source), message); err != nil {
		t.Fatal(err)
	}
	return message
}

func pack(t *testing.T, message proto.Message) []byte {
	t.Helper()
	data, err := proto.Marshal(message)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

type typedExtension struct {
	t    *testing.T
	conn *websocket.Conn
}

func (e *typedExtension) send(source string) {
	e.t.Helper()
	message := build(e.t, schema.Message("anybrowser.bridge.v1.ExtensionMessage"), source)
	if err := e.conn.Write(e.t.Context(), websocket.MessageBinary, pack(e.t, message)); err != nil {
		e.t.Fatal(err)
	}
}

func (e *typedExtension) receive() protoreflect.Message {
	e.t.Helper()
	ctx, cancel := context.WithTimeout(e.t.Context(), patience)
	defer cancel()
	kind, data, err := e.conn.Read(ctx)
	if err != nil {
		e.t.Fatal(err)
	}
	if kind != websocket.MessageBinary {
		e.t.Errorf("got the text frame %s", data)
	}
	message := dynamicpb.NewMessage(schema.Message("anybrowser.bridge.v1.ServerMessage"))
	if err := proto.Unmarshal(data, message); err != nil {
		e.t.Fatal(err)
	}
	return message
}

func (e *typedExtension) expect(kind protoreflect.Name) protoreflect.Message {
	e.t.Helper()
	message := e.receive()
	got := message.WhichOneof(message.Descriptor().Oneofs().ByName("message"))
	if got.Name() != kind {
		e.t.Fatalf("got %s, want %s", got.Name(), kind)
	}
	return message.Get(got).Message()
}

func text(message protoreflect.Message, name protoreflect.Name) string {
	return message.Get(message.Descriptor().Fields().ByName(name)).String()
}

func connectTyped(t *testing.T, b *Bridge, browser, version string) *typedExtension {
	t.Helper()
	conn, err := dial(t, b.Status().Port, "", chromeOrigin, wire.Subprotocols()...)
	if err != nil {
		t.Fatal(err)
	}
	extension := &typedExtension{t, conn}
	extension.send(`{"hello":{"extensionVersion":"` + version + `","userAgent":"test","browser":"` + browser + `","instanceId":"typed","services":["anybrowser.browser.v1.TabsService"]}}`)
	extension.expect("agents")
	return extension
}

func TestChoosesTheSubprotocol(t *testing.T) {
	b := startBridge(t, nil)
	for _, test := range []struct {
		offered []string
		want    string
	}{
		{[]string{manifest.JSONSubprotocol, manifest.ProtobufSubprotocol}, manifest.ProtobufSubprotocol},
		{[]string{manifest.JSONSubprotocol}, manifest.JSONSubprotocol},
		{nil, ""},
	} {
		conn, err := dial(t, b.Status().Port, "", chromeOrigin, test.offered...)
		if err != nil {
			t.Fatal(err)
		}
		if got := conn.Subprotocol(); got != test.want {
			t.Errorf("offered %v: got %q, want %q", test.offered, got, test.want)
		}
	}
}

func TestSpeaksTheTypedProtocolNextToJSON(t *testing.T) {
	b := startBridge(t, func(options *Options) { options.Version = "0.9.0" })
	typed := connectTyped(t, b, "safari", "0.8.0")
	connectExtension(t, b, chrome(), always("legacy"))
	other := joinBridge(t, b, nil)
	waitForBrowsers(t, other, "chrome", "safari")

	close := schema.Service("anybrowser.browser.v1.TabsService").Methods().ByName("Close")
	for _, agent := range []*Bridge{b, other} {
		request(agent, Call{Method: "tabs.list"}).gives(t, `"legacy"`)

		call := requestLater(agent, Call{Browser: "safari", Method: "tabs.close", Params: []byte(`{"tabIds":[1,2]}`)})
		asked := typed.expect("request")
		if method := text(asked, "method"); method != "anybrowser.browser.v1.TabsService/Close" {
			t.Errorf("asked for %s", method)
		}
		payload := pack(t, build(t, close.Output(), `{"closed":[1,2]}`))
		answer := dynamicpb.NewMessage(schema.Message("anybrowser.bridge.v1.ExtensionMessage"))
		response := answer.Mutable(answer.Descriptor().Fields().ByName("response")).Message()
		response.Set(response.Descriptor().Fields().ByName("id"), protoreflect.ValueOfString(text(asked, "id")))
		response.Set(response.Descriptor().Fields().ByName("payload"), protoreflect.ValueOfBytes(payload))
		if err := typed.conn.Write(t.Context(), websocket.MessageBinary, pack(t, answer)); err != nil {
			t.Fatal(err)
		}
		(<-call).gives(t, `{"closed":[1,2]}`)

		request(agent, Call{Browser: "safari", Method: "page.snapshot", Params: []byte(`{"tabId":1}`)}).failsWith(t, "does not have safari_page_snapshot")
		if got := request(agent, Call{Browser: "safari", Method: "tabs.close", Params: []byte(`{"tabIds":["one"]}`)}); got.err == nil {
			t.Errorf("sent parameters that do not fit, got %s", got.result)
		}
	}
	typed.send(`{"ping":{}}`)
	typed.expect("pong")
}
