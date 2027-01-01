package wire

import (
	"encoding/json"
	"fmt"
)

type RelayMessage interface{ relayMessage() }

type HostMessage interface{ hostMessage() }

type RelayRequest struct {
	Request
	Browser  string `json:"browser,omitempty"`
	Instance string `json:"instance,omitempty"`
}

type RelayAgent struct {
	Agent AgentInfo `json:"agent"`
}

type RelayProof struct {
	Proof string `json:"proof"`
}

type ReconnectingInstance struct {
	Browser    string  `json:"browser"`
	InstanceID string  `json:"instanceId,omitempty"`
	WaitMs     float64 `json:"waitMs"`
}

type Status struct {
	Extensions   []Hello
	Reconnecting []ReconnectingInstance
}

type Handover struct{}

func (RelayRequest) relayMessage() {}
func (RelayAgent) relayMessage()   {}
func (RelayProof) relayMessage()   {}

func (Response) hostMessage() {}
func (Status) hostMessage()   {}
func (Handover) hostMessage() {}

type taggedHello struct {
	Type string `json:"type"`
	Hello
}

func textFrame(value any) (Frame, error) {
	w := new(jsonWriter)
	w.value(value)
	data, err := w.result()
	return Frame{Data: data}, err
}

func EncodeForHost(message RelayMessage) (Frame, error) {
	switch message := message.(type) {
	case RelayRequest:
		return textFrame(struct {
			Type string `json:"type"`
			RelayRequest
		}{"request", message})
	case RelayAgent:
		return textFrame(struct {
			Type string `json:"type"`
			RelayAgent
		}{"agent", message})
	case RelayProof:
		return textFrame(struct {
			Type string `json:"type"`
			RelayProof
		}{"proof", message})
	}
	return Frame{}, fmt.Errorf("cannot send %T", message)
}

func EncodeForRelay(message HostMessage) (Frame, error) {
	switch message := message.(type) {
	case Response:
		return encodeResponse(message)
	case Status:
		return encodeStatus(message)
	case Handover:
		return textFrame(tagged{"handover"})
	}
	return Frame{}, fmt.Errorf("cannot send %T", message)
}

func encodeResponse(response Response) (Frame, error) {
	return textFrame(struct {
		Type   string          `json:"type"`
		ID     string          `json:"id"`
		OK     bool            `json:"ok"`
		Result json.RawMessage `json:"result,omitempty"`
		Error  *string         `json:"error,omitempty"`
	}{"response", response.ID, response.Error == nil, response.Result, response.Error})
}

func encodeStatus(status Status) (Frame, error) {
	extensions := make([]taggedHello, len(status.Extensions))
	for i, hello := range status.Extensions {
		extensions[i] = taggedHello{"hello", hello}
	}
	var first *taggedHello
	if len(extensions) > 0 {
		first = &extensions[0]
	}
	reconnecting := status.Reconnecting
	if reconnecting == nil {
		reconnecting = []ReconnectingInstance{}
	}
	return textFrame(struct {
		Type         string                 `json:"type"`
		Extension    *taggedHello           `json:"extension"`
		Extensions   []taggedHello          `json:"extensions"`
		Reconnecting []ReconnectingInstance `json:"reconnecting"`
	}{"status", first, extensions, reconnecting})
}

func DecodeFromRelay(frame Frame) (RelayMessage, bool) {
	var head tagged
	if json.Unmarshal(frame.Data, &head) != nil {
		return nil, false
	}
	switch head.Type {
	case "request":
		var request RelayRequest
		err := json.Unmarshal(frame.Data, &request)
		return request, err == nil && request.ID != "" && request.Method != ""
	case "agent":
		var message struct {
			Agent *AgentInfo `json:"agent"`
		}
		if json.Unmarshal(frame.Data, &message) != nil || message.Agent == nil {
			return nil, false
		}
		return RelayAgent{*message.Agent}, true
	case "proof":
		var message RelayProof
		err := json.Unmarshal(frame.Data, &message)
		return message, err == nil && message.Proof != ""
	}
	return nil, false
}

func DecodeFromHost(frame Frame) (HostMessage, bool) {
	var head tagged
	if json.Unmarshal(frame.Data, &head) != nil {
		return nil, false
	}
	switch head.Type {
	case "handover":
		return Handover{}, true
	case "response":
		message, ok := decodeJSONResponse(frame.Data)
		if !ok {
			return nil, false
		}
		return message.(Response), true
	case "status":
		return decodeStatus(frame.Data)
	}
	return nil, false
}

func decodeStatus(data []byte) (HostMessage, bool) {
	var message struct {
		Extension    json.RawMessage        `json:"extension"`
		Extensions   []json.RawMessage      `json:"extensions"`
		Reconnecting []ReconnectingInstance `json:"reconnecting"`
	}
	if json.Unmarshal(data, &message) != nil {
		return nil, false
	}
	listed := message.Extensions
	if listed == nil && len(message.Extension) > 0 && string(message.Extension) != "null" {
		listed = []json.RawMessage{message.Extension}
	}
	status := Status{Reconnecting: message.Reconnecting}
	for _, raw := range listed {
		hello, ok := decodeJSONHello(raw)
		if !ok {
			return nil, false
		}
		status.Extensions = append(status.Extensions, hello.(Hello))
	}
	return status, true
}
