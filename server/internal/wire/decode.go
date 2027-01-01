package wire

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math"
	"strconv"

	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/types/dynamicpb"
)

const noGroup = -1

func parseJSON(raw json.RawMessage) (any, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	var value any
	err := decoder.Decode(&value)
	return value, err
}

func messageFromJSON(descriptor protoreflect.MessageDescriptor, source any) (protoreflect.Message, error) {
	message := dynamicpb.NewMessage(descriptor)
	return message, fill(message, source)
}

func fill(message protoreflect.Message, source any) error {
	switch message.Descriptor().FullName() {
	case structName:
		return fillStruct(message, source)
	case valueName:
		return fillValue(message, source)
	}
	if source == nil {
		return nil
	}
	object, ok := source.(map[string]any)
	if !ok {
		return fmt.Errorf("%s needs an object", message.Descriptor().FullName())
	}
	fields := message.Descriptor().Fields()
	for i := range fields.Len() {
		field := fields.Get(i)
		value, given := object[field.JSONName()]
		if !given {
			continue
		}
		if value == nil && !isValue(field) {
			if field.FullName() == groupIDOfTab {
				message.Set(field, protoreflect.ValueOfInt64(noGroup))
			}
			continue
		}
		if err := setField(message, field, value); err != nil {
			return fmt.Errorf("%s: %w", field.JSONName(), err)
		}
	}
	return nil
}

func setField(message protoreflect.Message, field protoreflect.FieldDescriptor, value any) error {
	if field.IsMap() {
		return fmt.Errorf("map fields are not supported: %s", field.FullName())
	}
	if field.IsList() {
		items, ok := value.([]any)
		if !ok {
			items = []any{value}
		}
		list := message.Mutable(field).List()
		for _, item := range items {
			element, err := elementFromJSON(field, list.NewElement, item)
			if err != nil {
				return err
			}
			list.Append(element)
		}
		return nil
	}
	element, err := elementFromJSON(field, func() protoreflect.Value { return message.NewField(field) }, value)
	if err != nil {
		return err
	}
	message.Set(field, element)
	return nil
}

func elementFromJSON(field protoreflect.FieldDescriptor, create func() protoreflect.Value, value any) (protoreflect.Value, error) {
	if field.Message() != nil {
		element := create()
		return element, fill(element.Message(), value)
	}
	return scalarFromJSON(field, value)
}

func scalarFromJSON(field protoreflect.FieldDescriptor, value any) (protoreflect.Value, error) {
	switch field.Kind() {
	case protoreflect.BoolKind:
		if flag, ok := value.(bool); ok {
			return protoreflect.ValueOfBool(flag), nil
		}
	case protoreflect.StringKind:
		if text, ok := value.(string); ok {
			return protoreflect.ValueOfString(text), nil
		}
	case protoreflect.BytesKind:
		if text, ok := value.(string); ok {
			data, err := base64.StdEncoding.DecodeString(text)
			return protoreflect.ValueOfBytes(data), err
		}
	case protoreflect.EnumKind:
		return protoreflect.ValueOfEnum(enumNumber(field.Enum(), value)), nil
	case protoreflect.DoubleKind:
		if number, ok := value.(json.Number); ok {
			parsed, err := number.Float64()
			return protoreflect.ValueOfFloat64(parsed), err
		}
	case protoreflect.Int64Kind:
		whole, err := wholeNumber(value, math.MinInt64, math.MaxInt64)
		return protoreflect.ValueOfInt64(whole), err
	case protoreflect.Int32Kind:
		whole, err := wholeNumber(value, math.MinInt32, math.MaxInt32)
		return protoreflect.ValueOfInt32(int32(whole)), err
	case protoreflect.Uint32Kind:
		whole, err := wholeNumber(value, 0, math.MaxUint32)
		return protoreflect.ValueOfUint32(uint32(whole)), err
	}
	return protoreflect.Value{}, fmt.Errorf("cannot use %v as %s", value, field.Kind())
}

func wholeNumber(value any, least, most int64) (int64, error) {
	number, ok := value.(json.Number)
	if !ok {
		return 0, fmt.Errorf("cannot use %v as a number", value)
	}
	whole, err := strconv.ParseInt(number.String(), 10, 64)
	if err != nil {
		float, floatErr := number.Float64()
		if floatErr != nil || float != math.Trunc(float) || math.Abs(float) > 1<<53 {
			return 0, fmt.Errorf("%s is not a whole number", number)
		}
		whole = int64(float)
	}
	if whole < least || whole > most {
		return 0, fmt.Errorf("%s is out of range", number)
	}
	return whole, nil
}

func fillStruct(message protoreflect.Message, source any) error {
	object, ok := source.(map[string]any)
	if !ok {
		return fmt.Errorf("cannot use %v as an object", source)
	}
	entries := message.Mutable(message.Descriptor().Fields().ByName("fields")).Map()
	for key, value := range object {
		if err := fillValue(entries.Mutable(protoreflect.ValueOfString(key).MapKey()).Message(), value); err != nil {
			return err
		}
	}
	return nil
}

func fillValue(message protoreflect.Message, source any) error {
	field := func(name protoreflect.Name) protoreflect.FieldDescriptor {
		return message.Descriptor().Fields().ByName(name)
	}
	switch value := source.(type) {
	case nil:
		message.Set(field("null_value"), protoreflect.ValueOfEnum(0))
	case bool:
		message.Set(field("bool_value"), protoreflect.ValueOfBool(value))
	case string:
		message.Set(field("string_value"), protoreflect.ValueOfString(value))
	case json.Number:
		number, err := value.Float64()
		if err != nil {
			return err
		}
		message.Set(field("number_value"), protoreflect.ValueOfFloat64(number))
	case map[string]any:
		return fillStruct(message.Mutable(field("struct_value")).Message(), value)
	case []any:
		list := message.Mutable(field("list_value")).Message()
		values := list.Mutable(list.Descriptor().Fields().ByName("values")).List()
		for _, item := range value {
			if err := fillValue(values.AppendMutable().Message(), item); err != nil {
				return err
			}
		}
	default:
		return fmt.Errorf("cannot use %T as a value", source)
	}
	return nil
}
