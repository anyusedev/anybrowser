package wire

import (
	"encoding/json"
	"fmt"
	"sync"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/types/dynamicpb"

	"github.com/anyusedev/anybrowser/server/internal/schema"
)

const (
	serverMessageName    protoreflect.FullName = "anybrowser.bridge.v1.ServerMessage"
	extensionMessageName protoreflect.FullName = "anybrowser.bridge.v1.ExtensionMessage"
)

type protobufCodec struct {
	mu               sync.Mutex
	offered          map[string]bool
	extensionVersion string
	calls            map[string]*RPC
}

func newProtobufCodec() *protobufCodec {
	return &protobufCodec{calls: make(map[string]*RPC)}
}

func field(message protoreflect.Message, name protoreflect.Name) protoreflect.FieldDescriptor {
	return message.Descriptor().Fields().ByName(name)
}

func fillFrom(message protoreflect.Message, source any) error {
	raw, err := json.Marshal(source)
	if err != nil {
		return err
	}
	value, err := parseJSON(raw)
	if err != nil {
		return err
	}
	return fill(message, value)
}

func (c *protobufCodec) Encode(message ServerMessage) (Frame, error) {
	envelope := dynamicpb.NewMessage(schema.Message(serverMessageName))
	part := func(name protoreflect.Name) protoreflect.Message {
		return envelope.Mutable(field(envelope, name)).Message()
	}
	var err error
	switch message := message.(type) {
	case Pong:
		part("pong")
	case Agents:
		err = fillAgents(part("agents"), message.Agents)
	case Request:
		err = c.fillRequest(part("request"), message)
	default:
		err = fmt.Errorf("cannot send %T", message)
	}
	if err != nil {
		return Frame{}, err
	}
	data, err := proto.Marshal(envelope)
	return Frame{Data: data, Binary: true}, err
}

func fillAgents(target protoreflect.Message, sessions []AgentSession) error {
	list := target.Mutable(field(target, "agents")).List()
	for _, session := range sessions {
		err := fillFrom(list.AppendMutable().Message(), struct {
			Agent    AgentInfo      `json:"agent"`
			Activity *AgentActivity `json:"activity,omitempty"`
		}{session.AgentInfo, session.Activity})
		if err != nil {
			return err
		}
	}
	return nil
}

func (c *protobufCodec) fillRequest(target protoreflect.Message, request Request) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	rpc := FindRPC(request.Method, c.offered)
	if rpc == nil {
		return fmt.Errorf("Unknown method: %s", request.Method)
	}
	payload, err := rpc.EncodeParams(request.Params)
	if err != nil {
		return err
	}
	if request.Agent != nil {
		if err := fillFrom(target.Mutable(field(target, "agent")).Message(), request.Agent); err != nil {
			return err
		}
	}
	target.Set(field(target, "id"), protoreflect.ValueOfString(request.ID))
	target.Set(field(target, "method"), protoreflect.ValueOfString(rpc.Name))
	target.Set(field(target, "payload"), protoreflect.ValueOfBytes(payload))
	c.calls[request.ID] = rpc
	return nil
}

func (c *protobufCodec) Decode(frame Frame) (ExtensionMessage, bool) {
	if !frame.Binary {
		return nil, false
	}
	envelope := dynamicpb.NewMessage(schema.Message(extensionMessageName))
	if proto.Unmarshal(frame.Data, envelope) != nil {
		return nil, false
	}
	kind := envelope.WhichOneof(envelope.Descriptor().Oneofs().ByName("message"))
	if kind == nil {
		return nil, false
	}
	part := envelope.Get(kind).Message()
	switch kind.Name() {
	case "hello":
		return c.decodeHello(part)
	case "response":
		return c.decodeResponse(part)
	case "ping":
		return Ping{}, true
	case "reloading":
		return Reloading{}, true
	}
	return nil, false
}

func (c *protobufCodec) Forget(id string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.calls, id)
}

func (c *protobufCodec) decodeHello(source protoreflect.Message) (ExtensionMessage, bool) {
	listed := source.Get(field(source, "services")).List()
	services := make([]string, listed.Len())
	for i := range services {
		services[i] = listed.Get(i).String()
	}
	text := func(name protoreflect.Name) string { return source.Get(field(source, name)).String() }
	c.mu.Lock()
	c.offered = setOf(services)
	c.extensionVersion = text("extension_version")
	c.mu.Unlock()
	return Hello{
		ProtocolVersion:  schema.Load().ProtocolVersion,
		ExtensionVersion: text("extension_version"),
		UserAgent:        text("user_agent"),
		Browser:          text("browser"),
		InstanceID:       text("instance_id"),
		Label:            text("label"),
		Name:             text("name"),
		Services:         services,
	}, true
}

func (c *protobufCodec) decodeResponse(source protoreflect.Message) (ExtensionMessage, bool) {
	id := source.Get(field(source, "id")).String()
	c.mu.Lock()
	rpc := c.calls[id]
	delete(c.calls, id)
	extensionVersion := c.extensionVersion
	c.mu.Unlock()
	outcome := source.WhichOneof(source.Descriptor().Oneofs().ByName("outcome"))
	if outcome == nil {
		return nil, false
	}
	if outcome.Name() == "error" {
		failure := source.Get(outcome).Message()
		text := failure.Get(field(failure, "message")).String()
		return Response{ID: id, Error: &text}, true
	}
	if rpc == nil {
		return nil, false
	}
	result, err := rpc.DecodeResult(source.Get(outcome).Bytes(), extensionVersion)
	if err != nil {
		text := fmt.Sprintf("The browser's answer to %s could not be read.", rpc.Method)
		return Response{ID: id, Error: &text}, true
	}
	return Response{ID: id, Result: result}, true
}
