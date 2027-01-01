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

type Browser struct {
	ID     string `json:"id"`
	Label  string `json:"label"`
	Origin string `json:"origin"`
}

type Annotations struct {
	ReadOnlyHint    bool `json:"readOnlyHint"`
	DestructiveHint bool `json:"destructiveHint"`
	OpenWorldHint   bool `json:"openWorldHint"`
}

type Tool struct {
	Name        string          `json:"name"`
	Browser     string          `json:"browser"`
	Method      string          `json:"method"`
	Description string          `json:"description"`
	Output      string          `json:"output"`
	InputSchema json.RawMessage `json:"inputSchema"`
	Annotations Annotations     `json:"annotations"`
}

type Manifest struct {
	ServerName              string            `json:"serverName"`
	ServerPackage           string            `json:"serverPackage"`
	ExtensionLabel          string            `json:"extensionLabel"`
	ChromeWebStoreURL       string            `json:"chromeWebStoreUrl"`
	DefaultPort             int               `json:"defaultPort"`
	ProtocolVersion         int               `json:"protocolVersion"`
	ReplacedCloseCode       int               `json:"replacedCloseCode"`
	JSONSubprotocol         string            `json:"jsonSubprotocol"`
	ProtobufSubprotocol     string            `json:"protobufSubprotocol"`
	Browsers                []Browser         `json:"browsers"`
	Services                []string          `json:"services"`
	IdentifyInstancesTool   string            `json:"identifyInstancesTool"`
	NameInstanceTool        string            `json:"nameInstanceTool"`
	SharedTools             map[string]string `json:"sharedTools"`
	MethodAliases           map[string]string `json:"methodAliases"`
	BareResults             map[string]string `json:"bareResults"`
	InlinedResults          map[string]string `json:"inlinedResults"`
	EnumText                map[string]string `json:"enumText"`
	OmittedWhenEmpty        []string          `json:"omittedWhenEmpty"`
	OmittedWhenEmptyWithout map[string]string `json:"omittedWhenEmptyWithout"`
	NullWhenUnset           []string          `json:"nullWhenUnset"`
	Tools                   []Tool            `json:"tools"`
}

var Load = sync.OnceValue(func() *Manifest {
	loaded := new(Manifest)
	if err := json.Unmarshal(manifest, loaded); err != nil {
		panic(fmt.Errorf("read the generated manifest: %w", err))
	}
	return loaded
})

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
