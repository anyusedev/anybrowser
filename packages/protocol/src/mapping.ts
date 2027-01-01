import { create, fromJson, isFieldSet, ScalarType, toJson, type DescEnum, type DescField, type DescMessage, type JsonValue, type Message } from '@bufbuild/protobuf';
import { base64Decode, base64Encode } from '@bufbuild/protobuf/wire';
import { FeatureSet_FieldPresence, ValueSchema, type Value } from '@bufbuild/protobuf/wkt';

type Fields = Record<string, unknown>;

const NO_GROUP = -1n;
const STRUCT = 'google.protobuf.Struct';
const VALUE = 'google.protobuf.Value';

export const enumText: Record<string, string> = {
  ASK_ANSWER_TAB_CLOSED: 'tabClosed',
  DISPOSITION_CURRENT_TAB: 'CURRENT_TAB',
  DISPOSITION_NEW_TAB: 'NEW_TAB',
  DISPOSITION_NEW_WINDOW: 'NEW_WINDOW',
  PLAN_ACTION_TYPE_ADD_TO_GROUP: 'addToGroup',
  PLAN_ACTION_TYPE_CREATE_GROUP: 'createGroup',
  WINDOW_STATE_LOCKED_FULLSCREEN: 'locked-fullscreen',
};

export const omittedWhenEmpty = new Set([
  'anybrowser.browser.v1.Window.tabs',
  'anybrowser.chrome.v1.BookmarkTreeNode.children',
  'anybrowser.firefox.v1.BookmarkTreeNode.children',
]);
export const omittedWhenEmptyWithout: Record<string, string> = {
  'anybrowser.browser.v1.PlanServiceApplyResponse.actions': 'dryRun',
  'anybrowser.browser.v1.PlanServiceApplyResponse.groups': 'applied',
};
export const nullWhenUnset = new Set(['anybrowser.browser.v1.InstanceServiceSetNameResponse.name']);
const groupIdOfTab = 'anybrowser.browser.v1.Tab.group_id';

const keyOf = (field: DescField) => `${field.parent.typeName}.${field.name}`;
const isStruct = (message: DescMessage) => message.typeName === STRUCT;
const isValue = (message: DescMessage) => message.typeName === VALUE;
const asJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as JsonValue;

const textOfEnumValue = (type: DescEnum, name: string) => enumText[name] ?? name.slice(type.sharedPrefix?.length ?? 0).toLowerCase();
export const enumValueOf = (type: DescEnum, text: unknown) => type.values.find(({ number, name }) => number !== 0 && textOfEnumValue(type, name) === text);
const enumNumber = (type: DescEnum, text: unknown) => enumValueOf(type, text)?.number ?? 0;
const enumJson = (type: DescEnum, number: unknown) => {
  const value = type.values.find((candidate) => candidate.number === number && candidate.number !== 0);
  return value && textOfEnumValue(type, value.name);
};

const isInt64 = (scalar: ScalarType) => scalar === ScalarType.INT64;
const scalarFromJson = (scalar: ScalarType, value: unknown) => {
  if (scalar === ScalarType.BYTES) return base64Decode(value as string);
  return isInt64(scalar) ? BigInt(value as number) : value;
};
const scalarToJson = (scalar: ScalarType, value: unknown) => {
  if (scalar === ScalarType.BYTES) return base64Encode(value as Uint8Array);
  return isInt64(scalar) ? Number(value) : value;
};

function submessageFromJson(type: DescMessage, value: unknown): unknown {
  if (isStruct(type)) return asJson(value);
  if (isValue(type)) return fromJson(ValueSchema, asJson(value));
  return messageFromJson(type, value);
}

function submessageToJson(type: DescMessage, value: unknown, options: ToJsonOptions): unknown {
  if (isStruct(type)) return value;
  if (isValue(type)) return toJson(ValueSchema, value as Value);
  return messageToJson(type, value as Message, options);
}

function fieldFromJson(field: DescField, value: unknown): unknown {
  switch (field.fieldKind) {
    case 'scalar':
      return scalarFromJson(field.scalar, value);
    case 'enum':
      return enumNumber(field.enum, value);
    case 'message':
      return submessageFromJson(field.message, value);
    case 'list':
      return [value].flat().map((item) => {
        if (field.listKind === 'message') return submessageFromJson(field.message, item);
        if (field.listKind === 'enum') return enumNumber(field.enum, item);
        return scalarFromJson(field.scalar, item);
      });
    case 'map':
      throw new Error(`Map fields are not supported: ${keyOf(field)}`);
  }
}

function fieldToJson(field: DescField, value: unknown, options: ToJsonOptions): unknown {
  switch (field.fieldKind) {
    case 'scalar':
      return scalarToJson(field.scalar, value);
    case 'enum':
      return enumJson(field.enum, value);
    case 'message':
      return submessageToJson(field.message, value, options);
    case 'list':
      return (value as unknown[]).map((item) => {
        if (field.listKind === 'message') return submessageToJson(field.message, item, options);
        if (field.listKind === 'enum') return enumJson(field.enum, item);
        return scalarToJson(field.scalar, item);
      });
    case 'map':
      throw new Error(`Map fields are not supported: ${keyOf(field)}`);
  }
}

export interface ToJsonOptions {
  omitEmptyLists?: boolean;
  includes?: (field: DescField) => boolean;
}

export function messageFromJson(type: DescMessage, json: unknown): Message {
  const source = (json ?? {}) as Fields;
  const init: Fields = {};
  for (const field of type.fields) {
    const value = source[field.jsonName];
    const acceptsNull = field.fieldKind === 'message' && isValue(field.message);
    if (value === null && keyOf(field) === groupIdOfTab) init[field.localName] = NO_GROUP;
    else if (value !== undefined && (value !== null || acceptsNull)) init[field.localName] = fieldFromJson(field, value);
  }
  return create(type, init as never);
}

export function messageToJson(type: DescMessage, message: Message, options: ToJsonOptions = {}): Fields {
  const json: Fields = {};
  for (const field of type.fields) {
    if (options.includes && !options.includes(field)) continue;
    const key = keyOf(field);
    const value = (message as unknown as Fields)[field.localName];
    if (field.presence !== FeatureSet_FieldPresence.IMPLICIT && field.fieldKind !== 'list' && !isFieldSet(message, field)) {
      if (nullWhenUnset.has(key)) json[field.jsonName] = null;
      continue;
    }
    if (field.fieldKind === 'list' && !(value as unknown[]).length) {
      const companion = omittedWhenEmptyWithout[key];
      if (options.omitEmptyLists || omittedWhenEmpty.has(key) || (companion && (message as unknown as Fields)[companion] === undefined)) continue;
    }
    const converted = key === groupIdOfTab && value === NO_GROUP ? null : fieldToJson(field, value, options);
    if (converted !== undefined) json[field.jsonName] = converted;
  }
  return json;
}

function fieldIsKnown(field: DescField, value: unknown): boolean {
  return [value].flat().every((item) => {
    if (field.enum) return item === 0 || field.enum.values.some(({ number }) => number === item);
    return !field.message || isStruct(field.message) || isValue(field.message) || isFullyKnown(field.message, item as Message);
  });
}

export function isFullyKnown(type: DescMessage, message: Message): boolean {
  if (message.$unknown?.length) return false;
  return type.fields.every((field) => {
    const value = (message as unknown as Fields)[field.localName];
    return value === undefined || fieldIsKnown(field, value);
  });
}
