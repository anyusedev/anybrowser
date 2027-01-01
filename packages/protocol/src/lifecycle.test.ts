import { create, createFileRegistry, setExtension, type DescService } from '@bufbuild/protobuf';
import {
  EnumOptionsSchema,
  EnumValueOptionsSchema,
  FieldDescriptorProto_Label,
  FieldDescriptorProto_Type,
  FieldOptionsSchema,
  FileDescriptorProtoSchema,
  MethodOptionsSchema,
  ServiceOptionsSchema,
} from '@bufbuild/protobuf/wkt';
import { describe, expect, it } from 'vitest';
import { enum_value, field, LifecycleSchema, method, service } from './gen/agent_browser_bridge/lifecycle/v1/lifecycle_pb.ts';
import { lifecycleProblems } from './lifecycle.ts';

interface Marks {
  since?: string;
  deprecatedSince?: string;
  removedIn?: string;
  deprecated?: boolean;
}

function options(schema: typeof ServiceOptionsSchema | typeof MethodOptionsSchema | typeof FieldOptionsSchema | typeof EnumValueOptionsSchema, extension: unknown, { deprecated, ...marks }: Marks) {
  const message = create(schema as typeof FieldOptionsSchema, deprecated === undefined ? {} : { deprecated });
  if (Object.keys(marks).length) setExtension(message, extension as typeof field, create(LifecycleSchema, marks));
  return message;
}

function api(marks: { service?: Marks; method?: Marks; field?: Marks; value?: Marks }): DescService {
  const file = create(FileDescriptorProtoSchema, {
    name: 'test.proto',
    package: 'test.v1',
    syntax: 'proto3',
    enumType: [
      {
        name: 'Color',
        options: create(EnumOptionsSchema),
        value: [
          { name: 'COLOR_UNSPECIFIED', number: 0 },
          { name: 'COLOR_RED', number: 1, options: options(EnumValueOptionsSchema, enum_value, marks.value ?? {}) as never },
        ],
      },
    ],
    messageType: [
      {
        name: 'Item',
        field: [
          {
            name: 'color',
            number: 1,
            label: FieldDescriptorProto_Label.OPTIONAL,
            type: FieldDescriptorProto_Type.ENUM,
            typeName: '.test.v1.Color',
            options: options(FieldOptionsSchema, field, marks.field ?? {}),
          },
          { name: 'parent', number: 2, label: FieldDescriptorProto_Label.OPTIONAL, type: FieldDescriptorProto_Type.MESSAGE, typeName: '.test.v1.Item' },
        ],
      },
    ],
    service: [
      {
        name: 'ItemsService',
        options: options(ServiceOptionsSchema, service, marks.service ?? { since: '1.0.0' }) as never,
        method: [{ name: 'Get', inputType: '.test.v1.Item', outputType: '.test.v1.Item', options: options(MethodOptionsSchema, method, marks.method ?? {}) as never }],
      },
    ],
  });
  return createFileRegistry(file, () => undefined).getService('test.v1.ItemsService')!;
}

const problems = (marks: Parameters<typeof api>[0], current = '1.1.0') => lifecycleProblems([api(marks)], current);

describe('lifecycleProblems', () => {
  it('accepts an API that only says when it was added', () => {
    expect(problems({ field: { since: '1.1.0' }, value: { since: '1.1.0' }, method: { since: '1.0.1' } })).toEqual([]);
  });

  it('accepts a deprecation that leaves a minor release before removal', () => {
    const marks = { deprecated: true, deprecatedSince: '1.1.0', removedIn: '1.2.0' };
    expect(problems({ method: marks, field: marks, value: marks })).toEqual([]);
    expect(problems({ field: { ...marks, removedIn: '2.0.0' } })).toEqual([]);
  });

  it('requires every service to say when it was added', () => {
    expect(problems({ service: {} })).toEqual(['test.v1.ItemsService has no since']);
  });

  it('requires real versions', () => {
    expect(problems({ field: { since: 'soon' } })).toEqual(['test.v1.Item.color has "soon", which is not a version like 1.2.3']);
  });

  it('keeps deprecated and deprecated_since together', () => {
    expect(problems({ method: { deprecated: true } })).toEqual(['test.v1.ItemsService/Get is deprecated but has no deprecated_since']);
    expect(problems({ value: { deprecatedSince: '1.1.0' } })).toEqual(['test.v1.Color.COLOR_RED has deprecated_since but not deprecated = true']);
  });

  it('refuses a deprecation before the release that added it', () => {
    expect(problems({ field: { deprecated: true, deprecatedSince: '1.0.0' } })).toEqual(['test.v1.Item.color is deprecated before it was added']);
  });

  it('refuses a removal without enough notice', () => {
    expect(problems({ field: { removedIn: '1.2.0' } })).toEqual(['test.v1.Item.color has removed_in but no deprecated_since']);
    expect(problems({ field: { deprecated: true, deprecatedSince: '1.1.0', removedIn: '1.1.9' } })).toEqual([
      'test.v1.Item.color must stay deprecated for at least one minor release',
    ]);
  });

  it('refuses marks for a release after the next one', () => {
    expect(problems({ service: { since: '1.2.0' } })).toEqual(['test.v1.ItemsService says 1.2.0, but the next release is 1.1.0']);
    expect(problems({ field: { since: '1.1.1' } })).toEqual(['test.v1.Item.color says 1.1.1, but the next release is 1.1.0']);
    expect(problems({ method: { deprecated: true, deprecatedSince: '2.0.0' } })).toEqual(['test.v1.ItemsService/Get says 2.0.0, but the next release is 1.1.0']);
  });

  it('points out what is overdue for removal', () => {
    expect(problems({ field: { deprecated: true, deprecatedSince: '1.1.0', removedIn: '1.2.0' } }, '1.2.0')).toEqual(['test.v1.Item.color was due to be removed in 1.2.0']);
  });
});
