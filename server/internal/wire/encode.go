package wire

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"slices"

	"google.golang.org/protobuf/reflect/protoreflect"

	"github.com/anyusedev/anybrowser/server/internal/schema"
)

type jsonWriter struct {
	buffer           bytes.Buffer
	err              error
	extensionVersion string
}

func (w *jsonWriter) includes(field protoreflect.FieldDescriptor) bool {
	return schema.IsInRelease(field, w.extensionVersion)
}

func (w *jsonWriter) raw(text string) { w.buffer.WriteString(text) }

func (w *jsonWriter) value(value any) {
	encoder := json.NewEncoder(&w.buffer)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(value); err != nil {
		w.err = err
		return
	}
	w.buffer.Truncate(w.buffer.Len() - 1)
}

func (w *jsonWriter) result() (json.RawMessage, error) {
	if w.err != nil {
		return nil, w.err
	}
	return w.buffer.Bytes(), nil
}

type objectWriter struct {
	*jsonWriter
	started bool
}

func (w *objectWriter) key(name string) {
	if w.started {
		w.raw(",")
	}
	w.started = true
	w.value(name)
	w.raw(":")
}

func (w *jsonWriter) message(message protoreflect.Message) {
	switch message.Descriptor().FullName() {
	case structName:
		w.structValue(message)
		return
	case valueName:
		w.openValue(message)
		return
	}
	w.raw("{")
	w.members(&objectWriter{jsonWriter: w}, message, "")
	w.raw("}")
}

func (w *jsonWriter) members(object *objectWriter, message protoreflect.Message, except string) {
	fields := message.Descriptor().Fields()
	for i := range fields.Len() {
		field := fields.Get(i)
		if field.JSONName() == except || !w.includes(field) {
			continue
		}
		switch presenceOf(message, field) {
		case shown:
			object.key(field.JSONName())
			w.field(field, message.Get(field))
		case shownAsNull:
			object.key(field.JSONName())
			w.raw("null")
		}
	}
}

type presence int

const (
	hidden presence = iota
	shown
	shownAsNull
)

func presenceOf(message protoreflect.Message, field protoreflect.FieldDescriptor) presence {
	name := string(field.FullName())
	switch {
	case field.IsList():
		if message.Get(field).List().Len() == 0 && omitsEmptyList(message, name) {
			return hidden
		}
	case field.HasPresence() && !message.Has(field):
		if rules().nullWhenUnset[name] {
			return shownAsNull
		}
		return hidden
	case field.FullName() == groupIDOfTab && message.Get(field).Int() == noGroup:
		return shownAsNull
	case field.Kind() == protoreflect.EnumKind:
		if _, known := textOfEnum(field.Enum(), message.Get(field).Enum()); !known {
			return hidden
		}
	}
	return shown
}

func omitsEmptyList(message protoreflect.Message, name string) bool {
	if rules().omittedWhenEmpty[name] {
		return true
	}
	companion, ok := rules().omittedWhenEmptyWithout[name]
	return ok && !message.Has(message.Descriptor().Fields().ByJSONName(companion))
}

func (w *jsonWriter) field(field protoreflect.FieldDescriptor, value protoreflect.Value) {
	if field.IsMap() {
		w.err = fmt.Errorf("map fields are not supported: %s", field.FullName())
		return
	}
	if !field.IsList() {
		w.element(field, value)
		return
	}
	w.raw("[")
	list := value.List()
	for i := range list.Len() {
		if i > 0 {
			w.raw(",")
		}
		w.element(field, list.Get(i))
	}
	w.raw("]")
}

func (w *jsonWriter) element(field protoreflect.FieldDescriptor, value protoreflect.Value) {
	switch field.Kind() {
	case protoreflect.MessageKind:
		w.message(value.Message())
	case protoreflect.EnumKind:
		text, known := textOfEnum(field.Enum(), value.Enum())
		if !known {
			w.raw("null")
			return
		}
		w.value(text)
	case protoreflect.BytesKind:
		w.value(base64.StdEncoding.EncodeToString(value.Bytes()))
	default:
		w.value(value.Interface())
	}
}

func (w *jsonWriter) structValue(message protoreflect.Message) {
	entries := message.Get(message.Descriptor().Fields().ByName("fields")).Map()
	keys := make([]string, 0, entries.Len())
	entries.Range(func(key protoreflect.MapKey, _ protoreflect.Value) bool {
		keys = append(keys, key.String())
		return true
	})
	slices.Sort(keys)
	object := &objectWriter{jsonWriter: w}
	w.raw("{")
	for _, key := range keys {
		object.key(key)
		w.openValue(entries.Get(protoreflect.ValueOfString(key).MapKey()).Message())
	}
	w.raw("}")
}

func (w *jsonWriter) openValue(message protoreflect.Message) {
	kind := message.WhichOneof(message.Descriptor().Oneofs().ByName("kind"))
	if kind == nil || kind.Name() == "null_value" {
		w.raw("null")
		return
	}
	value := message.Get(kind)
	switch kind.Name() {
	case "struct_value":
		w.structValue(value.Message())
	case "list_value":
		list := value.Message()
		w.openList(list.Get(list.Descriptor().Fields().ByName("values")).List())
	default:
		w.value(value.Interface())
	}
}

func (w *jsonWriter) openList(values protoreflect.List) {
	w.raw("[")
	for i := range values.Len() {
		if i > 0 {
			w.raw(",")
		}
		w.openValue(values.Get(i).Message())
	}
	w.raw("]")
}
