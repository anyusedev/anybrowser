import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
  COLOR_OLD = 2 [deprecated = true];
}
message Item {
  string name = 1;
  optional int32 size = 2;
  Color color = 3;
  repeated Item children = 4;
  string old = 5 [deprecated = true];
}
message GetRequest {}
service ItemsService {
  rpc Get(GetRequest) returns (Item);
  rpc Old(GetRequest) returns (Item) {
    option deprecated = true;
  }
}`;

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'anybrowser-api-'));
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

function load(name: string, body: string) {
  const path = join(dir, name);
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, 'items.proto'), `syntax = "proto3";\npackage test.v1;\n${body}`);
  return loadApi(path);
}

const changesAfter = (...replacements: [string, string][]) => {
  const next = replacements.reduce((body, [from, to]) => {
    expect(body).toContain(from);
    return body.replace(from, to);
  }, RELEASED);
  return apiChanges(load('released', RELEASED), load('next', next));
};

describe('apiChanges', () => {
  it('accepts the API it started from', () => {
    expect(changesAfter()).toEqual([]);
    const current = loadApi(join(ROOT, 'proto'));
    expect(apiChanges(current, current)).toEqual([]);
  });

  it('accepts additions, and new names for what is sent as a number', () => {
    expect(
      changesAfter(
        ['string old = 5 [deprecated = true];', 'string old = 5 [deprecated = true];\n optional string note = 6;\n repeated string tags = 7;\n Item parent = 8;'],
        ['string name = 1;', 'string title = 1;'],
        ['COLOR_RED = 1;', 'COLOR_CRIMSON = 1;\n COLOR_BLUE = 3;'],
        ['rpc Get(', 'rpc List(GetRequest) returns (Item);\n rpc Get('],
      ),
    ).toEqual([]);
  });

  it('accepts removing what the release had deprecated', () => {
    expect(
      changesAfter(['string old = 5 [deprecated = true];', ''], ['COLOR_OLD = 2 [deprecated = true];', ''], [
        'rpc Old(GetRequest) returns (Item) {\n    option deprecated = true;\n  }',
        '',
      ]),
    ).toEqual([]);
  });

  it('refuses removing anything else', () => {
    expect(changesAfter(['optional int32 size = 2;', ''], ['COLOR_RED = 1;', ''])).toEqual([
      'test.v1.Item.size was removed or renumbered without being deprecated in the release',
      'test.v1.Color.COLOR_RED was removed or renumbered without being deprecated in the release',
    ]);
    expect(changesAfter(['rpc Get(', 'rpc Fetch('])).toEqual(['test.v1.ItemsService/Get was removed or renumbered without being deprecated in the release']);
    expect(changesAfter(['service ItemsService', 'service ThingsService'])).toEqual([
      'test.v1.ItemsService was removed or renumbered without being deprecated in the release',
    ]);
  });

  it('refuses a new number for a field', () => {
    expect(changesAfter(['optional int32 size = 2;', 'optional int32 size = 9;'])).toEqual([
      'test.v1.Item.size was removed or renumbered without being deprecated in the release',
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
    expect(changesAfter(['string name = 1;', 'string name = 1;\n string id = 6;'])).toEqual([
      'test.v1.Item.id is new and must be optional, because the release does not send it',
    ]);
  });
});
