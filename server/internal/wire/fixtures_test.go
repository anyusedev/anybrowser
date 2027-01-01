package wire

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/types/dynamicpb"

	"github.com/anyusedev/anybrowser/server/internal/schema"
)

type sample struct {
	JSON  json.RawMessage `json:"json"`
	Bytes []byte          `json:"bytes"`
}

type fixtureCall struct {
	Browser string   `json:"browser"`
	Method  string   `json:"method"`
	RPC     string   `json:"rpc"`
	Params  sample   `json:"params"`
	Results []sample `json:"results"`
}

type fixtureFrame struct {
	Message json.RawMessage `json:"message"`
	Frame   []byte          `json:"frame"`
}

type fixtureSet struct {
	Services        []string       `json:"services"`
	Calls           []fixtureCall  `json:"calls"`
	ExtensionFrames []fixtureFrame `json:"extensionFrames"`
	ServerFrames    []fixtureFrame `json:"serverFrames"`
}

func loadFixtures(t *testing.T) fixtureSet {
	t.Helper()
	raw, err := os.ReadFile("../schema/gen/fixtures.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixtures fixtureSet
	if err := json.Unmarshal(raw, &fixtures); err != nil {
		t.Fatal(err)
	}
	return fixtures
}

func sameJSON(t *testing.T, got, want []byte) {
	t.Helper()
	var gotValue, wantValue any
	if err := json.Unmarshal(got, &gotValue); err != nil {
		t.Fatalf("%v in %s", err, got)
	}
	if err := json.Unmarshal(want, &wantValue); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(gotValue, wantValue) {
		t.Errorf("got  %s\nwant %s", got, want)
	}
}

func sameMessage(t *testing.T, descriptor protoreflect.MessageDescriptor, got, want []byte) {
	t.Helper()
	gotMessage, wantMessage := dynamicpb.NewMessage(descriptor), dynamicpb.NewMessage(descriptor)
	if err := proto.Unmarshal(got, gotMessage); err != nil {
		t.Fatal(err)
	}
	if err := proto.Unmarshal(want, wantMessage); err != nil {
		t.Fatal(err)
	}
	if !proto.Equal(gotMessage, wantMessage) {
		t.Errorf("got  %v\nwant %v", gotMessage, wantMessage)
	}
}

func rpcNamed(t *testing.T, name string) *RPC {
	t.Helper()
	for _, rpc := range rpcs() {
		if rpc.Name == name {
			return rpc
		}
	}
	t.Fatalf("no rpc %s", name)
	return nil
}

func TestCallsMatchTheExtension(t *testing.T) {
	for _, call := range loadFixtures(t).Calls {
		t.Run(call.Browser+" "+call.Method, func(t *testing.T) {
			rpc := rpcNamed(t, call.RPC)
			if rpc.Method != call.Method {
				t.Errorf("%s is called %s, want %s", call.RPC, rpc.Method, call.Method)
			}
			params, err := rpc.EncodeParams(call.Params.JSON)
			if err != nil {
				t.Fatal(err)
			}
			sameMessage(t, rpc.input, params, call.Params.Bytes)
			for _, result := range call.Results {
				decoded, err := rpc.DecodeResult(result.Bytes, "")
				if err != nil {
					t.Fatal(err)
				}
				sameJSON(t, decoded, result.JSON)
			}
		})
	}
}

func TestFixturesCoverEveryRPC(t *testing.T) {
	covered := make(map[string]bool)
	for _, call := range loadFixtures(t).Calls {
		covered[call.RPC] = true
	}
	for _, rpc := range rpcs() {
		if !covered[rpc.Name] {
			t.Errorf("no fixture for %s", rpc.Name)
		}
	}
}

func TestReadsExtensionFrames(t *testing.T) {
	for _, fixture := range loadFixtures(t).ExtensionFrames {
		t.Run(string(fixture.Message), func(t *testing.T) {
			typed, ok := newProtobufCodec().Decode(Frame{Data: fixture.Frame, Binary: true})
			if !ok {
				t.Fatal("the protobuf frame could not be read")
			}
			plain, ok := jsonCodec{}.Decode(Frame{Data: fixture.Message})
			if !ok {
				t.Fatal("the JSON frame could not be read")
			}
			if !reflect.DeepEqual(typed, plain) {
				t.Errorf("protobuf gave %+v, JSON gave %+v", typed, plain)
			}
		})
	}
}

func serverMessage(t *testing.T, raw json.RawMessage) ServerMessage {
	t.Helper()
	var head tagged
	if err := json.Unmarshal(raw, &head); err != nil {
		t.Fatal(err)
	}
	var err error
	var message ServerMessage
	switch head.Type {
	case "pong":
		message = Pong{}
	case "agents":
		var agents Agents
		err = json.Unmarshal(raw, &agents)
		message = agents
	case "request":
		var request Request
		err = json.Unmarshal(raw, &request)
		message = request
	}
	if err != nil || message == nil {
		t.Fatalf("cannot read %s: %v", raw, err)
	}
	return message
}

func TestWritesServerFrames(t *testing.T) {
	fixtures := loadFixtures(t)
	typed := newProtobufCodec()
	typed.offered = setOf(fixtures.Services)
	for _, fixture := range fixtures.ServerFrames {
		t.Run(string(fixture.Message), func(t *testing.T) {
			message := serverMessage(t, fixture.Message)
			frame, err := typed.Encode(message)
			if err != nil || !frame.Binary {
				t.Fatalf("frame %+v, error %v", frame, err)
			}
			sameMessage(t, schema.Message(serverMessageName), frame.Data, fixture.Frame)
			frame, err = jsonCodec{}.Encode(message)
			if err != nil || frame.Binary {
				t.Fatalf("frame %+v, error %v", frame, err)
			}
			sameJSON(t, frame.Data, fixture.Message)
		})
	}
}
