package schema

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"sync"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protodesc"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/reflect/protoregistry"
	"google.golang.org/protobuf/types/descriptorpb"
)

//go:embed gen/api.binpb
var descriptors []byte

//go:embed gen/manifest.json
var manifest []byte

//go:embed gen/live.html
var LiveView string

//go:embed gen/surface.json
var surface []byte

type Browser struct {
	ID      string   `json:"id"`
	Label   string   `json:"label"`
	Origin  string   `json:"origin"`
	Methods []string `json:"methods"`
}

type Annotations struct {
	Title           string `json:"title"`
	ReadOnlyHint    bool   `json:"readOnlyHint"`
	DestructiveHint *bool  `json:"destructiveHint"`
	OpenWorldHint   *bool  `json:"openWorldHint"`
	IdempotentHint  bool   `json:"idempotentHint"`
}

type Tool struct {
	Name        string          `json:"name"`
	Title       string          `json:"title"`
	Browser     string          `json:"browser"`
	Method      string          `json:"method"`
	Description string          `json:"description"`
	Output      string          `json:"output"`
	InputSchema json.RawMessage `json:"inputSchema"`
	Annotations Annotations     `json:"annotations"`
	Meta        map[string]any  `json:"_meta"`
}

type Manifest struct {
	ServerName              string              `json:"serverName"`
	ServerPackage           string              `json:"serverPackage"`
	ExtensionLabel          string              `json:"extensionLabel"`
	ChromeWebStoreURL       string              `json:"chromeWebStoreUrl"`
	DefaultPort             int                 `json:"defaultPort"`
	ProtocolVersion         int                 `json:"protocolVersion"`
	FirstTypedRelease       string              `json:"firstTypedRelease"`
	ReplacedCloseCode       int                 `json:"replacedCloseCode"`
	JSONSubprotocol         string              `json:"jsonSubprotocol"`
	ProtobufSubprotocol     string              `json:"protobufSubprotocol"`
	Browsers                []Browser           `json:"browsers"`
	Services                []string            `json:"services"`
	IdentifyInstancesTool   string              `json:"identifyInstancesTool"`
	NameInstanceTool        string              `json:"nameInstanceTool"`
	SharedTools             map[string]string   `json:"sharedTools"`
	SharedArguments         map[string][]string `json:"sharedArguments"`
	MethodAliases           map[string]string   `json:"methodAliases"`
	BareResults             map[string]string   `json:"bareResults"`
	InlinedResults          map[string]string   `json:"inlinedResults"`
	EnumText                map[string]string   `json:"enumText"`
	OmittedWhenEmpty        []string            `json:"omittedWhenEmpty"`
	OmittedWhenEmptyWithout map[string]string   `json:"omittedWhenEmptyWithout"`
	NullWhenUnset           []string            `json:"nullWhenUnset"`
	Tools                   []Tool              `json:"tools"`
}

type PromptArgument struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

type Prompt struct {
	Name             string         `json:"name"`
	Title            string         `json:"title"`
	Description      string         `json:"description"`
	Argument         PromptArgument `json:"argument"`
	Text             string         `json:"text"`
	TextWithArgument string         `json:"textWithArgument"`
}

type Resource struct {
	URI         string         `json:"uri"`
	Name        string         `json:"name"`
	Description string         `json:"description"`
	MimeType    string         `json:"mimeType"`
	Meta        map[string]any `json:"_meta"`
}

type Live struct {
	Resource Resource `json:"resource"`
	Tools    []Tool   `json:"tools"`
}

type Surface struct {
	Version             string   `json:"version"`
	Instructions        string   `json:"instructions"`
	ArgumentPlaceholder string   `json:"argumentPlaceholder"`
	Tools               []Tool   `json:"tools"`
	Prompts             []Prompt `json:"prompts"`
	Live                Live     `json:"live"`
}

func parse[T any](name string, source []byte) *T {
	parsed := new(T)
	if err := json.Unmarshal(source, parsed); err != nil {
		panic(fmt.Errorf("read the generated %s: %w", name, err))
	}
	return parsed
}

var Load = sync.OnceValue(func() *Manifest { return parse[Manifest]("manifest", manifest) })

var LoadSurface = sync.OnceValue(func() *Surface { return parse[Surface]("surface", surface) })

var Files = sync.OnceValue(func() *protoregistry.Files {
	set := new(descriptorpb.FileDescriptorSet)
	if err := proto.Unmarshal(descriptors, set); err != nil {
		panic(fmt.Errorf("read the generated descriptors: %w", err))
	}
	files, err := protodesc.NewFiles(set)
	if err != nil {
		panic(fmt.Errorf("link the generated descriptors: %w", err))
	}
	return files
})

func Message(name protoreflect.FullName) protoreflect.MessageDescriptor {
	return find[protoreflect.MessageDescriptor](name)
}

func Service(name protoreflect.FullName) protoreflect.ServiceDescriptor {
	return find[protoreflect.ServiceDescriptor](name)
}

func find[D protoreflect.Descriptor](name protoreflect.FullName) D {
	descriptor, err := Files().FindDescriptorByName(name)
	if err != nil {
		panic(fmt.Errorf("find %s in the generated descriptors: %w", name, err))
	}
	return descriptor.(D)
}
