package schema

import (
	"encoding/json"
	"testing"

	"google.golang.org/protobuf/reflect/protoreflect"
)

func TestManifestDescribesEveryTool(t *testing.T) {
	manifest := Load()
	browsers := make(map[string]bool)
	for _, browser := range manifest.Browsers {
		browsers[browser.ID] = true
	}
	names := make(map[string]bool)
	for _, tool := range manifest.Tools {
		if names[tool.Name] {
			t.Errorf("%s is listed twice", tool.Name)
		}
		names[tool.Name] = true
		if !browsers[tool.Browser] || tool.Method == "" || tool.Description == "" {
			t.Errorf("%s is incomplete: %+v", tool.Name, tool)
		}
		if tool.Output != "json" && tool.Output != "text" && tool.Output != "image" {
			t.Errorf("%s has output %q", tool.Name, tool.Output)
		}
		var input struct {
			Type       string                     `json:"type"`
			Properties map[string]json.RawMessage `json:"properties"`
		}
		if err := json.Unmarshal(tool.InputSchema, &input); err != nil || input.Type != "object" || input.Properties["instance"] == nil {
			t.Errorf("%s has the schema %s", tool.Name, tool.InputSchema)
		}
	}
	if !names["chrome_tabs_list"] || !names["safari_tabs_list"] || !names["firefox_tabs_list"] {
		t.Error("a browser has no tools")
	}
}

func TestDescriptorsHoldEveryService(t *testing.T) {
	for _, service := range Load().Services {
		if Service(protoreflect.FullName(service)).Methods().Len() == 0 {
			t.Errorf("%s has no methods", service)
		}
	}
}
