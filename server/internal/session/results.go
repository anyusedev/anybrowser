package session

import (
	"bytes"
	"encoding/json"
	"fmt"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func textContent(text string) mcp.Content { return &mcp.TextContent{Text: text} }

func textResult(text string) *mcp.CallToolResult {
	return &mcp.CallToolResult{Content: []mcp.Content{textContent(text)}}
}

func failure(err error) *mcp.CallToolResult {
	result := textResult(err.Error())
	result.IsError = true
	return result
}

func indented(source json.RawMessage) (string, error) {
	var buffer bytes.Buffer
	err := json.Indent(&buffer, source, "", "  ")
	return buffer.String(), err
}

func jsonResult(value any) (*mcp.CallToolResult, error) {
	var buffer bytes.Buffer
	encoder := json.NewEncoder(&buffer)
	encoder.SetEscapeHTML(false)
	encoder.SetIndent("", "  ")
	if err := encoder.Encode(value); err != nil {
		return nil, err
	}
	return textResult(string(bytes.TrimSpace(buffer.Bytes()))), nil
}

func plainText(result json.RawMessage) string {
	var text string
	if json.Unmarshal(result, &text) == nil && string(result) != "null" {
		return text
	}
	return string(result)
}

func format(output string, result json.RawMessage) (*mcp.CallToolResult, error) {
	switch output {
	case "text":
		return textResult(plainText(result)), nil
	case "image":
		var image struct {
			Data     []byte `json:"data"`
			MimeType string `json:"mimeType"`
		}
		if err := json.Unmarshal(result, &image); err != nil {
			return nil, fmt.Errorf("The browser returned an unreadable image: %w", err)
		}
		return &mcp.CallToolResult{Content: []mcp.Content{&mcp.ImageContent{Data: image.Data, MIMEType: image.MimeType}}}, nil
	}
	text, err := indented(result)
	if err != nil {
		return nil, err
	}
	return textResult(text), nil
}
