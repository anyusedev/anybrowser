import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiChanges } from './apiChanges.ts';
import { loadApi } from './loadApi.ts';
import { ROOT } from './releases.ts';

const RELEASED = `
enum Color {
  COLOR_UNSPECIFIED = 0;
  COLOR_RED = 1;
  COLOR_OLD = 2 [(anybrowser.lifecycle.v1.enum_value).removed_in = "0.9.0"];
}
message Item {
  string name = 1;
  optional int32 size = 2;
  Color color = 3;
  repeated Item children = 4;
  string old = 5 [(anybrowser.lifecycle.v1.field).removed_in = "0.9.0"];
}
message GetRequest {}
service ItemsService {
  rpc Get(GetRequest) returns (Item);
  rpc Old(GetRequest) returns (Item) {
    option (anybrowser.lifecycle.v1.method).removed_in = "0.9.0";
  }
}`;

const lineWith = (text: string) => RELEASED.split('\n').find((line) => line.includes(text))!;
const OLD_FIELD = lineWith('string old');
const OLD_VALUE = lineWith('COLOR_OLD');
const OLD_METHOD = RELEASED.slice(RELEASED.indexOf('  rpc Old'), RELEASED.lastIndexOf('}'));

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'anybrowser-api-'));
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

function load(name: string, body: string) {
  const path = join(dir, name);
  mkdirSync(path, { recursive: true });
  cpSync(join(ROOT, 'proto/anybrowser/lifecycle'), join(path, 'anybrowser/lifecycle'), { recursive: true });
  writeFileSync(join(path, 'items.proto'), `syntax = "proto3";\npackage test.v1;\nimport "anybrowser/lifecycle/v1/lifecycle.proto";\n${body}`);
  return loadApi(path);
}

const NEW_FIELD = '[(anybrowser.lifecycle.v1.field).since = "0.9.0"]';
const NEW_VALUE = '[(anybrowser.lifecycle.v1.enum_value).since = "0.9.0"]';
const newMethod = (since: string) => `rpc List(GetRequest) returns (Item) { option (anybrowser.lifecycle.v1.method).since = "${since}"; }\n rpc Get(`;
const ADDITIONS: [string, string][] = [
  ['optional int32 size = 2;', `optional int32 size = 2;\n optional string note = 6 ${NEW_FIELD};\n repeated string tags = 7 ${NEW_FIELD};\n Item parent = 8 ${NEW_FIELD};`],
  ['COLOR_RED = 1;', `COLOR_CRIMSON = 1;\n COLOR_BLUE = 3 ${NEW_VALUE};`],
  ['rpc Get(', newMethod('0.9.0')],
];

const withChanges = (replacements: [string, string][]) =>
  replacements.reduce((body, [from, to]) => {
    expect(body).toContain(from);
    return body.replace(from, to);
  }, RELEASED);
const changesSince = (extensionVersion: string | undefined, ...replacements: [string, string][]) =>
  apiChanges(load('released', RELEASED), load('next', withChanges(replacements)), extensionVersion);
const changesAfter = (...replacements: [string, string][]) => changesSince(undefined, ...replacements);

describe('apiChanges', () => {
  it('accepts the API it started from', () => {
    expect(changesAfter()).toEqual([]);
    const current = loadApi(join(ROOT, 'proto'));
    expect(apiChanges(current, current)).toEqual([]);
  });

  it('accepts additions that say since when, and new names for what is sent as a number', () => {
    expect(changesSince('0.8.0', ...ADDITIONS, ['string name = 1;', 'string title = 1;'])).toEqual([]);
  });

  it('refuses additions that do not say since when', () => {
    expect(
      changesAfter(['string name = 1;', 'string name = 1;\n optional string note = 6;'], ['COLOR_RED = 1;', 'COLOR_RED = 1;\n COLOR_BLUE = 3;'], [
        'rpc Get(',
        'rpc List(GetRequest) returns (Item);\n rpc Get(',
      ]),
    ).toEqual(['test.v1.Color.COLOR_BLUE is new and needs a since', 'test.v1.Item.note is new and needs a since', 'test.v1.ItemsService/List is new and needs a since']);
    expect(changesAfter(['service ItemsService', 'service OtherService {}\nservice ItemsService'])).toEqual(['test.v1.OtherService is new and needs a since']);
  });

  it('refuses a since that the released extension contradicts', () => {
    expect(changesSince('0.9.0', ['rpc Get(', newMethod('0.9.0')])).toEqual([
      'test.v1.ItemsService/List is new but has the since 0.9.0, and extension 0.9.0 does not have it',
    ]);
  });

  it('accepts removing what the release had planned to remove', () => {
    expect(
      changesAfter([OLD_FIELD, ''], [OLD_VALUE, ''], [OLD_METHOD, '']),
    ).toEqual([]);
  });

  it('refuses removing anything else', () => {
    expect(changesAfter(['optional int32 size = 2;', ''], ['COLOR_RED = 1;', ''])).toEqual([
      'test.v1.Item.size was removed or renumbered, but the release has no removed_in for it',
      'test.v1.Color.COLOR_RED was removed or renumbered, but the release has no removed_in for it',
    ]);
    expect(changesAfter(['rpc Get(', 'rpc Fetch('])).toEqual([
      'test.v1.ItemsService/Get was removed or renumbered, but the release has no removed_in for it',
      'test.v1.ItemsService/Fetch is new and needs a since',
    ]);
    expect(changesAfter(['service ItemsService', 'service ThingsService'])).toEqual([
      'test.v1.ItemsService was removed or renumbered, but the release has no removed_in for it',
      'test.v1.ThingsService is new and needs a since',
    ]);
  });

  it('refuses a new number for a field', () => {
    expect(changesAfter(['optional int32 size = 2;', `optional int32 size = 9 ${NEW_FIELD};`])).toEqual([
      'test.v1.Item.size was removed or renumbered, but the release has no removed_in for it',
    ]);
  });

  it('refuses a new type', () => {
    expect(changesAfter(['optional int32 size = 2;', 'optional string size = 2;'])).toEqual(['test.v1.Item.size changed from int32 to string']);
    expect(changesAfter(['repeated Item children = 4;', 'Item children = 4;'])).toEqual(['test.v1.Item.children changed from repeated message to message']);
  });

  it('refuses making a field required or optional', () => {
    expect(changesAfter(['optional int32 size = 2;', 'int32 size = 2;'])).toEqual(['test.v1.Item.size changed from optional to required']);
    expect(changesAfter(['string name = 1;', 'optional string name = 1;'])).toEqual(['test.v1.Item.name changed from required to optional']);
  });

  it('refuses a new field that the release would have to send', () => {
    expect(changesAfter(['string name = 1;', `string name = 1;\n string id = 6 ${NEW_FIELD};`])).toEqual([
      'test.v1.Item.id is new and must be optional, because the release does not send it',
    ]);
  });
});
