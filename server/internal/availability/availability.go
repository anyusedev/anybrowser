package availability

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"sync"

	"google.golang.org/protobuf/reflect/protoreflect"

	"github.com/anyusedev/anybrowser/server/internal/schema"
	"github.com/anyusedev/anybrowser/server/internal/wire"
)

type Gaps struct {
	Tools     []string
	Arguments []string
}

type offeredTool struct {
	suffix     string
	parameters map[string]bool
}

type toolKey struct{ browser, method string }

var offeredTools = sync.OnceValue(func() map[toolKey]offeredTool {
	offered := make(map[toolKey]offeredTool)
	for _, tool := range schema.Load().Tools {
		var input struct {
			Properties map[string]json.RawMessage `json:"properties"`
		}
		if err := json.Unmarshal(tool.InputSchema, &input); err != nil {
			panic(fmt.Errorf("read the arguments of %s: %w", tool.Name, err))
		}
		parameters := make(map[string]bool, len(input.Properties))
		for name := range input.Properties {
			parameters[name] = true
		}
		offered[toolKey{tool.Browser, tool.Method}] = offeredTool{strings.TrimPrefix(tool.Name, tool.Browser), parameters}
	}
	return offered
})

var suffixes = sync.OnceValue(func() map[string]string {
	byMethod := make(map[string]string)
	for key, tool := range offeredTools() {
		byMethod[key.method] = tool.suffix
	}
	return byMethod
})

func TakesArguments(method string) bool {
	_, ok := suffixes()[method]
	return ok || schema.Load().SharedArguments[method] != nil
}

func argumentsOf(browser, method string) map[string]bool {
	if offered, ok := offeredTools()[toolKey{browser, method}]; ok {
		return offered.parameters
	}
	arguments := make(map[string]bool)
	for _, name := range schema.Load().SharedArguments[method] {
		arguments[name] = true
	}
	return arguments
}

func ToolName(browser, method string) string {
	if name, ok := schema.Load().SharedTools[method]; ok {
		return name
	}
	if suffix, ok := suffixes()[method]; ok && findBrowser(browser) != nil {
		return browser + suffix
	}
	return method
}

func findBrowser(id string) *schema.Browser {
	browsers := schema.Load().Browsers
	if i := slices.IndexFunc(browsers, func(browser schema.Browser) bool { return browser.ID == id }); i >= 0 {
		return &browsers[i]
	}
	return nil
}

func inputsOf(hello wire.Hello) map[string]protoreflect.MessageDescriptor {
	typedVersion := schema.LaterRelease(hello.ExtensionVersion, schema.Load().FirstTypedRelease)
	inputs := make(map[string]protoreflect.MessageDescriptor)
	for _, name := range schema.Load().Services {
		service := schema.Service(protoreflect.FullName(name))
		if hello.Services != nil && !slices.Contains(hello.Services, name) || !schema.IsInRelease(service, typedVersion) {
			continue
		}
		methods := service.Methods()
		for i := range methods.Len() {
			rpc := methods.Get(i)
			method := wire.MethodOf(name + "/" + string(rpc.Name()))
			if _, newer := inputs[method]; !newer && schema.IsInRelease(rpc, hello.ExtensionVersion) {
				inputs[method] = rpc.Input()
			}
		}
	}
	return inputs
}

func GapsOf(hello wire.Hello) Gaps {
	var gaps Gaps
	browser := findBrowser(hello.Browser)
	if browser == nil {
		return gaps
	}
	inputs := inputsOf(hello)
	for _, method := range browser.Methods {
		name := ToolName(hello.Browser, method)
		input, has := inputs[method]
		if !has {
			if !slices.Contains(gaps.Tools, name) {
				gaps.Tools = append(gaps.Tools, name)
			}
			continue
		}
		parameters := argumentsOf(hello.Browser, method)
		fields := input.Fields()
		for i := range fields.Len() {
			field := fields.Get(i)
			if parameters[field.JSONName()] && !schema.IsInRelease(field, hello.ExtensionVersion) {
				gaps.Arguments = append(gaps.Arguments, name+"."+field.JSONName())
			}
		}
	}
	return gaps
}

func UnsupportedArguments(hello wire.Hello, method string, params json.RawMessage) []string {
	var given map[string]any
	if json.Unmarshal(params, &given) != nil {
		return nil
	}
	input, has := inputsOf(hello)[method]
	if !has {
		return nil
	}
	check := &argumentCheck{version: hello.ExtensionVersion}
	check.message(input, given, "")
	return check.unsupported
}

type argumentCheck struct {
	version     string
	unsupported []string
}

func (c *argumentCheck) report(path string) {
	if !slices.Contains(c.unsupported, path) {
		c.unsupported = append(c.unsupported, path)
	}
}

func (c *argumentCheck) message(descriptor protoreflect.MessageDescriptor, given map[string]any, prefix string) {
	fields := descriptor.Fields()
	for i := range fields.Len() {
		field := fields.Get(i)
		if value := given[field.JSONName()]; value != nil {
			c.field(field, value, prefix+field.JSONName())
		}
	}
}

func (c *argumentCheck) field(field protoreflect.FieldDescriptor, value any, path string) {
	if !schema.IsInRelease(field, c.version) {
		c.report(path)
		return
	}
	items, isList := value.([]any)
	if !isList {
		items = []any{value}
	}
	for _, item := range items {
		if field.Enum() != nil {
			if known := wire.EnumValue(field.Enum(), item); known != nil && !schema.IsInRelease(known, c.version) {
				c.report(fmt.Sprintf("%s %q", path, item))
			}
		} else if nested, ok := item.(map[string]any); ok && field.Message() != nil {
			c.message(field.Message(), nested, path+".")
		}
	}
}
