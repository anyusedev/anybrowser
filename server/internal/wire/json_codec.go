package wire

import (
	"encoding/json"
	"fmt"
)

type jsonCodec struct{}

func (jsonCodec) Encode(message ServerMessage) (Frame, error) {
	w := new(jsonWriter)
	switch message := message.(type) {
	case Pong:
		w.value(tagged{"pong"})
	case Agents:
		if message.Agents == nil {
			message.Agents = []AgentSession{}
		}
		w.value(struct {
			Type string `json:"type"`
			Agents
		}{"agents", message})
	case Request:
		w.value(struct {
			Type string `json:"type"`
			Request
		}{"request", message})
	default:
		return Frame{}, fmt.Errorf("cannot send %T", message)
	}
	data, err := w.result()
	return Frame{Data: data}, err
}

func (jsonCodec) Forget(string) {}

type tagged struct {
	Type string `json:"type"`
}

func (jsonCodec) Decode(frame Frame) (ExtensionMessage, bool) {
	if frame.Binary {
		return nil, false
	}
	var head tagged
	if json.Unmarshal(frame.Data, &head) != nil {
		return nil, false
	}
	switch head.Type {
	case "ping":
		return Ping{}, true
	case "reloading":
		return Reloading{}, true
	case "hello":
		return decodeJSONHello(frame.Data)
	case "response":
		return decodeJSONResponse(frame.Data)
	}
	return nil, false
}

func decodeJSONHello(data []byte) (ExtensionMessage, bool) {
	var required struct {
		ProtocolVersion  *int    `json:"protocolVersion"`
		ExtensionVersion *string `json:"extensionVersion"`
		UserAgent        *string `json:"userAgent"`
	}
	hello := Hello{Browser: "chrome"}
	if json.Unmarshal(data, &required) != nil || json.Unmarshal(data, &hello) != nil {
		return nil, false
	}
	complete := required.ProtocolVersion != nil && required.ExtensionVersion != nil && required.UserAgent != nil
	return hello, complete
}

func decodeJSONResponse(data []byte) (ExtensionMessage, bool) {
	var response struct {
		ID     *string         `json:"id"`
		OK     *bool           `json:"ok"`
		Result json.RawMessage `json:"result"`
		Error  *string         `json:"error"`
	}
	if json.Unmarshal(data, &response) != nil || response.ID == nil || response.OK == nil {
		return nil, false
	}
	if !*response.OK {
		return Response{ID: *response.ID, Error: response.Error}, response.Error != nil
	}
	if response.Result == nil {
		response.Result = json.RawMessage("null")
	}
	return Response{ID: *response.ID, Result: response.Result}, true
}
