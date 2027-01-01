package connector

import (
	"bytes"
	"encoding/json"
)

const (
	initializeID     = `"anybrowser-connector-initialize"`
	internalError    = -32603
	updatedMessage   = "The browser bridge server was updated while handling this request; please retry."
	cutOffMessage    = "The browser bridge server restarted while running this tool, so it may or may not have taken effect; check before trying again."
	restartingAdvice = "The browser bridge server is restarting after an error; please retry in a few seconds."
)

var listsChanged = []string{"notifications/tools/list_changed", "notifications/prompts/list_changed"}

type message struct {
	ID     json.RawMessage `json:"id"`
	Method string          `json:"method"`
	Params json.RawMessage `json:"params"`
	Error  json.RawMessage `json:"error"`
}

func parse(line []byte) message {
	var parsed message
	if json.Unmarshal(line, &parsed) != nil {
		return message{}
	}
	return parsed
}

func keyOf(id json.RawMessage) string {
	if string(id) == "null" {
		return ""
	}
	return string(id)
}

func (m message) key() string { return keyOf(m.ID) }

func (m message) isRequest() bool { return m.Method != "" && m.key() != "" }

func (m message) isResponse() bool { return m.Method == "" && m.key() != "" }

func (m message) cancels() string {
	if m.Method != "notifications/cancelled" {
		return ""
	}
	var params struct {
		RequestID json.RawMessage `json:"requestId"`
	}
	if json.Unmarshal(m.Params, &params) != nil {
		return ""
	}
	return keyOf(params.RequestID)
}

func terminated(line []byte) []byte {
	return append(bytes.TrimRight(line, "\r\n"), '\n')
}

func encode(fields any) []byte {
	source, err := json.Marshal(fields)
	if err != nil {
		panic(err)
	}
	return append(source, '\n')
}

func notification(method string) []byte {
	return encode(map[string]string{"jsonrpc": "2.0", "method": method})
}

func errorAnswer(key, text string) []byte {
	return encode(map[string]any{
		"jsonrpc": "2.0",
		"id":      json.RawMessage(key),
		"error":   map[string]any{"code": internalError, "message": text},
	})
}

func replayed(initialize []byte) []byte {
	var fields map[string]json.RawMessage
	if json.Unmarshal(initialize, &fields) != nil {
		return initialize
	}
	fields["id"] = json.RawMessage(initializeID)
	return encode(fields)
}
