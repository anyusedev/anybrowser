package wire

import "github.com/anyusedev/anybrowser/server/internal/schema"

type Frame struct {
	Data   []byte
	Binary bool
}

type Codec interface {
	Encode(ServerMessage) (Frame, error)
	Decode(Frame) (ExtensionMessage, bool)
	Forget(id string)
}

func Subprotocols() []string {
	manifest := schema.Load()
	return []string{manifest.ProtobufSubprotocol, manifest.JSONSubprotocol}
}

func NewCodec(subprotocol string) Codec {
	if subprotocol == schema.Load().ProtobufSubprotocol {
		return newProtobufCodec()
	}
	return jsonCodec{}
}
