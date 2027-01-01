package wire

import (
	"slices"

	"github.com/anyusedev/anybrowser/server/internal/schema"
)

type Frame struct {
	Data   []byte
	Binary bool
}

type Codec interface {
	Encode(ServerMessage) (Frame, error)
	Decode(Frame) (ExtensionMessage, bool)
}

func ChooseSubprotocol(offered []string) string {
	manifest := schema.Load()
	for _, subprotocol := range []string{manifest.ProtobufSubprotocol, manifest.JSONSubprotocol} {
		if slices.Contains(offered, subprotocol) {
			return subprotocol
		}
	}
	return ""
}

func NewCodec(subprotocol string) Codec {
	if subprotocol == schema.Load().ProtobufSubprotocol {
		return newProtobufCodec()
	}
	return jsonCodec{}
}
