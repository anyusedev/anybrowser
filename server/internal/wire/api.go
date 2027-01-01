package wire

import (
	"encoding/json"
	"strings"
	"sync"
	"unicode"
	"unicode/utf8"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/types/dynamicpb"

	"github.com/anyusedev/anybrowser/server/internal/schema"
)

type RPC struct {
	Name    string
	Method  string
	Service string
	input   protoreflect.MessageDescriptor
	output  protoreflect.MessageDescriptor
}

var rpcs = sync.OnceValue(func() []*RPC {
	var all []*RPC
	for _, service := range schema.Load().Services {
		methods := schema.Service(protoreflect.FullName(service)).Methods()
		for i := range methods.Len() {
			method := methods.Get(i)
			name := service + "/" + string(method.Name())
			all = append(all, &RPC{Name: name, Method: MethodOf(name), Service: service, input: method.Input(), output: method.Output()})
		}
	}
	return all
})

func lowerFirst(text string) string {
	first, size := utf8.DecodeRuneInString(text)
	if size == 0 {
		return ""
	}
	return string(unicode.ToLower(first)) + text[size:]
}

func MethodOf(rpcName string) string {
	service, rpc, _ := strings.Cut(rpcName, "/")
	namespace := strings.TrimSuffix(service[strings.LastIndex(service, ".")+1:], "Service")
	method := lowerFirst(namespace) + "." + lowerFirst(rpc)
	if alias, ok := schema.Load().MethodAliases[method]; ok {
		return alias
	}
	return method
}

func FindRPC(method string, offered map[string]bool) *RPC {
	for _, rpc := range rpcs() {
		if rpc.Method == method && offered[rpc.Service] {
			return rpc
		}
	}
	return nil
}

func (rpc *RPC) EncodeParams(params json.RawMessage) ([]byte, error) {
	source, err := parseJSON(params)
	if err != nil {
		return nil, err
	}
	message, err := messageFromJSON(rpc.input, source)
	if err != nil {
		return nil, err
	}
	return proto.Marshal(message.Interface())
}

func (rpc *RPC) DecodeResult(payload []byte, extensionVersion string) (json.RawMessage, error) {
	message := dynamicpb.NewMessage(rpc.output)
	if err := proto.Unmarshal(payload, message); err != nil {
		return nil, err
	}
	w := &jsonWriter{extensionVersion: extensionVersion}
	manifest := schema.Load()
	if bare, ok := manifest.BareResults[rpc.Method]; ok {
		field := rpc.output.Fields().ByJSONName(bare)
		if w.includes(field) && presenceOf(message, field) == shown {
			w.field(field, message.Get(field))
		} else {
			w.raw("null")
		}
		return w.result()
	}
	inlined, ok := manifest.InlinedResults[rpc.Method]
	if !ok {
		w.message(message)
		return w.result()
	}
	object := &objectWriter{jsonWriter: w}
	w.raw("{")
	w.members(object, message.Get(rpc.output.Fields().ByJSONName(inlined)).Message(), "")
	w.members(object, message, inlined)
	w.raw("}")
	return w.result()
}
