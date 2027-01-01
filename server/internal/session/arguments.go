package session

import (
	"bytes"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"sync"

	"github.com/google/jsonschema-go/jsonschema"

	"github.com/anyusedev/anybrowser/server/internal/instances"
)

type arguments struct {
	schema   *jsonschema.Schema
	names    []string
	resolved *jsonschema.Resolved
}

func parseArguments(source json.RawMessage) func() (*arguments, error) {
	return sync.OnceValues(func() (*arguments, error) {
		schema := new(jsonschema.Schema)
		if err := json.Unmarshal(source, schema); err != nil {
			return nil, err
		}
		resolved, err := schema.Resolve(nil)
		if err != nil {
			return nil, err
		}
		names, err := propertyNames(source)
		return &arguments{schema, names, resolved}, err
	})
}

func (a *arguments) read(source json.RawMessage) (map[string]any, error) {
	given := map[string]any{}
	if len(source) > 0 {
		if err := json.Unmarshal(source, &given); err != nil {
			return nil, err
		}
	}
	if given == nil {
		given = map[string]any{}
	}
	if unknown := a.unknown(given); len(unknown) > 0 {
		return nil, fmt.Errorf("Unknown argument %s. It takes %s.", instances.ListOf(unknown), instances.ListOf(a.names))
	}
	complete, err := normalise(a.schema, given)
	if err != nil {
		return nil, err
	}
	if err := a.resolved.Validate(complete); err != nil {
		return nil, err
	}
	return complete.(map[string]any), nil
}

func (a *arguments) unknown(given map[string]any) []string {
	if !refusesOthers(a.schema) {
		return nil
	}
	return slices.DeleteFunc(slices.Sorted(maps.Keys(given)), func(name string) bool { return slices.Contains(a.names, name) })
}

func refusesOthers(schema *jsonschema.Schema) bool {
	return schema.AdditionalProperties != nil && schema.AdditionalProperties.Not != nil
}

func propertyNames(source json.RawMessage) ([]string, error) {
	var input struct {
		Properties json.RawMessage `json:"properties"`
	}
	if err := json.Unmarshal(source, &input); err != nil || input.Properties == nil {
		return nil, err
	}
	decoder := json.NewDecoder(bytes.NewReader(input.Properties))
	if _, err := decoder.Token(); err != nil {
		return nil, err
	}
	var names []string
	for decoder.More() {
		name, err := decoder.Token()
		if err != nil {
			return nil, err
		}
		names = append(names, name.(string))
		var property json.RawMessage
		if err := decoder.Decode(&property); err != nil {
			return nil, err
		}
	}
	return names, nil
}

func normalise(schema *jsonschema.Schema, value any) (any, error) {
	switch value := value.(type) {
	case map[string]any:
		if schema.Properties == nil || schema.AdditionalProperties != nil && !refusesOthers(schema) {
			return value, nil
		}
		return normaliseObject(schema, value)
	case []any:
		if schema.Items == nil {
			return value, nil
		}
		items := make([]any, len(value))
		for i, item := range value {
			var err error
			if items[i], err = normalise(schema.Items, item); err != nil {
				return nil, err
			}
		}
		return items, nil
	}
	return value, nil
}

func normaliseObject(schema *jsonschema.Schema, given map[string]any) (map[string]any, error) {
	known := make(map[string]any, len(given))
	for name, property := range schema.Properties {
		value, present := given[name]
		if !present {
			if property.Default == nil {
				continue
			}
			if err := json.Unmarshal(property.Default, &value); err != nil {
				return nil, fmt.Errorf("default of %s: %w", name, err)
			}
		}
		complete, err := normalise(property, value)
		if err != nil {
			return nil, err
		}
		known[name] = complete
	}
	return known, nil
}

func decode[T any](arguments map[string]any) (T, error) {
	var decoded T
	source, err := json.Marshal(arguments)
	if err != nil {
		return decoded, err
	}
	err = json.Unmarshal(source, &decoded)
	return decoded, err
}
