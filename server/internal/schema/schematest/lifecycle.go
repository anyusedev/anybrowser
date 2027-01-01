package schematest

import (
	"testing"

	"google.golang.org/protobuf/reflect/protoreflect"

	"github.com/anyusedev/anybrowser/server/internal/schema"
)

func Mark(t *testing.T, marks map[protoreflect.FullName]schema.Lifecycle) {
	t.Helper()
	files := schema.Files()
	for name := range marks {
		if _, err := files.FindDescriptorByName(name); err != nil {
			t.Fatal(err)
		}
	}
	original := schema.LifecycleOf
	schema.LifecycleOf = func(element protoreflect.Descriptor) schema.Lifecycle {
		if lifecycle, marked := marks[element.FullName()]; marked {
			return lifecycle
		}
		return original(element)
	}
	t.Cleanup(func() { schema.LifecycleOf = original })
}
