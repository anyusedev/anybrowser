package wire

import (
	"strings"
	"sync"
	"unicode"

	"google.golang.org/protobuf/reflect/protoreflect"

	"github.com/anyusedev/anybrowser/server/internal/schema"
)

const (
	structName   protoreflect.FullName = "google.protobuf.Struct"
	valueName    protoreflect.FullName = "google.protobuf.Value"
	groupIDOfTab protoreflect.FullName = "anybrowser.browser.v1.Tab.group_id"
)

type mappingRules struct {
	omittedWhenEmpty        map[string]bool
	omittedWhenEmptyWithout map[string]string
	nullWhenUnset           map[string]bool
	enumText                map[string]string
}

var rules = sync.OnceValue(func() mappingRules {
	manifest := schema.Load()
	return mappingRules{
		omittedWhenEmpty:        setOf(manifest.OmittedWhenEmpty),
		omittedWhenEmptyWithout: manifest.OmittedWhenEmptyWithout,
		nullWhenUnset:           setOf(manifest.NullWhenUnset),
		enumText:                manifest.EnumText,
	}
})

func setOf(items []string) map[string]bool {
	set := make(map[string]bool, len(items))
	for _, item := range items {
		set[item] = true
	}
	return set
}

func isValue(field protoreflect.FieldDescriptor) bool {
	return field.Message() != nil && !field.IsList() && field.Message().FullName() == valueName
}

func enumPrefix(descriptor protoreflect.EnumDescriptor) string {
	var prefix strings.Builder
	for i, letter := range string(descriptor.Name()) {
		if i > 0 && unicode.IsUpper(letter) {
			prefix.WriteByte('_')
		}
		prefix.WriteRune(unicode.ToUpper(letter))
	}
	prefix.WriteByte('_')
	return prefix.String()
}

func textOf(descriptor protoreflect.EnumDescriptor, name string) string {
	if text, ok := rules().enumText[name]; ok {
		return text
	}
	return strings.ToLower(strings.TrimPrefix(name, enumPrefix(descriptor)))
}

func textOfEnum(descriptor protoreflect.EnumDescriptor, number protoreflect.EnumNumber) (string, bool) {
	value := descriptor.Values().ByNumber(number)
	if value == nil || number == 0 {
		return "", false
	}
	return textOf(descriptor, string(value.Name())), true
}

func EnumValue(descriptor protoreflect.EnumDescriptor, text any) protoreflect.EnumValueDescriptor {
	values := descriptor.Values()
	for i := range values.Len() {
		value := values.Get(i)
		if value.Number() != 0 && textOf(descriptor, string(value.Name())) == text {
			return value
		}
	}
	return nil
}

func enumNumber(descriptor protoreflect.EnumDescriptor, text any) protoreflect.EnumNumber {
	if value := EnumValue(descriptor, text); value != nil {
		return value.Number()
	}
	return 0
}
