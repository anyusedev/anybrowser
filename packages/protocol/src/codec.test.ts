import { create, fromBinary, toBinary } from '@bufbuild/protobuf';
import { describe, expect, it } from 'vitest';
import { servicesFor } from './api.ts';
import type { Browser } from './browsers.ts';
import { chooseSubprotocol, EXTENSION_SUBPROTOCOLS, extensionCodec, JSON_SUBPROTOCOL, PROTOBUF_SUBPROTOCOL, serverCodec } from './codec.ts';
import { ExtensionMessageSchema, ServerMessageSchema } from './gen/anybrowser/bridge/v1/bridge_pb.ts';
import type { AgentSession, ExtensionToServer, HelloMessage, ServerToExtension } from './messages.ts';

const hello: HelloMessage = { type: 'hello', protocolVersion: 1, extensionVersion: '1.0.0', userAgent: 'test', browser: 'chrome', instanceId: 'abc', label: 'Chrome', name: 'Work' };
const agent: AgentSession = {
  serverVersion: '1.0.0',
  client: { name: 'claude-code', version: '2.0' },
  sessionId: 's1',
  startedAt: 1789000000000,
  project: { name: 'site', path: '/work/site' },
  activity: { lastUsedAt: 1789000000001, lastTool: 'tabs.list', calls: 0, instances: [{ browser: 'chrome', instanceId: 'abc' }] },
};
const { activity: _activity, ...agentInfo } = agent;

function pair(subprotocol = PROTOBUF_SUBPROTOCOL, browser: Browser = 'chrome') {
  const server = serverCodec(subprotocol);
  const extension = extensionCodec(subprotocol, servicesFor(browser));
  const toServer = (message: ExtensionToServer) => server.decode(extension.encode(message));
  const toExtension = (message: ServerToExtension) => extension.decode(server.encode(message));
  return { server, extension, toServer, toExtension };
}

function introduced(browser: Browser = 'chrome') {
  const both = pair(PROTOBUF_SUBPROTOCOL, browser);
  both.toServer({ ...hello, browser });
  return both;
}

describe('subprotocols', () => {
  it('prefers protobuf, falls back to JSON and ignores others', () => {
    expect(chooseSubprotocol(new Set(EXTENSION_SUBPROTOCOLS))).toBe(PROTOBUF_SUBPROTOCOL);
    expect(chooseSubprotocol(new Set([JSON_SUBPROTOCOL]))).toBe(JSON_SUBPROTOCOL);
    expect(chooseSubprotocol(new Set(['chat']))).toBe(false);
  });

  it('offers JSON first, which servers that do not know the protocols select', () => {
    expect(EXTENSION_SUBPROTOCOLS[0]).toBe(JSON_SUBPROTOCOL);
  });
});

describe.each([PROTOBUF_SUBPROTOCOL, JSON_SUBPROTOCOL, ''])('codecs for "%s"', (subprotocol) => {
  it('carry every message from the extension', () => {
    const { toServer } = pair(subprotocol);
    const { instanceId: _id, label: _label, name: _name, ...anonymous } = hello;
    for (const message of [hello, anonymous, { type: 'ping' }, { type: 'reloading' }, { type: 'response', id: '1', ok: false, error: 'No' }] as ExtensionToServer[]) {
      const { services, ...decoded } = toServer(message) as HelloMessage;
      expect(decoded).toEqual(message);
      expect(services).toEqual(message.type === 'hello' && subprotocol === PROTOBUF_SUBPROTOCOL ? servicesFor('chrome') : undefined);
    }
  });

  it('carry every message from the server', () => {
    const { toServer, toExtension } = pair(subprotocol);
    toServer(hello);
    const messages: ServerToExtension[] = [
      { type: 'pong' },
      { type: 'agents', agents: [] },
      { type: 'agents', agents: [agent, { serverVersion: '1.0.0', client: null }] },
      { type: 'request', id: '1', method: 'tabs.close', params: { tabIds: [1, 2] } },
      { type: 'request', id: '2', method: 'cdp.send', params: { tabId: 1, method: 'Page.reload', params: {} }, agent: agentInfo },
    ];
    for (const message of messages) expect(toExtension(message)).toEqual(message);
  });

  it('carry results', () => {
    const { toServer, toExtension } = pair(subprotocol);
    toServer(hello);
    toExtension({ type: 'request', id: '1', method: 'page.evaluate', params: { tabId: 1, expression: '1' } });
    expect(toServer({ type: 'response', id: '1', ok: true, result: { value: null } })).toEqual({ type: 'response', id: '1', ok: true, result: { value: null } });
  });

  it('ignore frames they cannot read', () => {
    const { server, extension } = pair(subprotocol);
    for (const frame of ['{not json', '{"type":"unknown"}', new Uint8Array([255, 255]), new Uint8Array()]) {
      expect(server.decode(frame)).toBeUndefined();
      expect(extension.decode(frame)).toBeUndefined();
    }
  });
});

describe('protobuf codecs', () => {
  it('names the typed method on the wire', () => {
    const { server } = introduced();
    const frame = server.encode({ type: 'request', id: '1', method: 'tabs.group', params: { tabIds: [1] } }) as Uint8Array;
    expect(fromBinary(ServerMessageSchema, frame).message.value).toMatchObject({ method: 'anybrowser.browser.v1.TabsService/Group' });
  });

  it.each(['chrome', 'firefox'] as const)('calls the history service of %s itself', (browser) => {
    const { server } = introduced(browser);
    const frame = server.encode({ type: 'request', id: '1', method: 'history.search', params: { text: '' } }) as Uint8Array;
    expect(fromBinary(ServerMessageSchema, frame).message.value).toMatchObject({ method: `anybrowser.${browser}.v1.HistoryService/Search` });
  });

  it('refuses methods whose service the browser did not offer', () => {
    const { server } = introduced('safari');
    expect(() => server.encode({ type: 'request', id: '1', method: 'tabs.list', params: {} })).not.toThrow();
    expect(() => server.encode({ type: 'request', id: '2', method: 'tabGroups.list', params: {} })).toThrow('Unknown method: tabGroups.list');
  });

  it('passes on a method the extension does not have, so it can answer that it is unknown', () => {
    const { extension } = pair();
    const frame = toBinary(
      ServerMessageSchema,
      create(ServerMessageSchema, { message: { case: 'request', value: { id: '1', method: 'anybrowser.browser.v1.TabsService/Fold', payload: new Uint8Array([1]) } } }),
    );
    expect(extension.decode(frame)).toEqual({ type: 'request', id: '1', method: 'tabs.fold', params: undefined });
  });

  it.each([
    ['bytes it cannot read', 'TabsService/Close', [255]],
    ['an argument it does not know', 'TabsService/List', [0x98, 0x06, 1]],
    ['an argument it does not know inside another', 'PlanService/Apply', [0x12, 3, 0x98, 0x06, 1]],
    ['a value it does not know', 'TabGroupsService/Update', [0x18, 99]],
  ])('answers a request that holds %s with an error', (_what, method, payload) => {
    const { extension } = pair();
    const value = { id: '1', method: `anybrowser.browser.v1.${method}`, payload: new Uint8Array(payload) };
    const decoded = extension.decode(toBinary(ServerMessageSchema, create(ServerMessageSchema, { message: { case: 'request', value } })));
    expect(decoded).toEqual({ type: 'unreadable', id: '1', error: expect.stringMatching(/^This extension does not know every argument or value passed to .*, so nothing was done\./) });
  });

  it('ignores what it does not know in messages that no agent wrote', () => {
    const { extension } = pair();
    const value = { id: '1', method: 'anybrowser.browser.v1.ChatService/Peek', payload: new Uint8Array([0x98, 0x06, 1]) };
    expect(extension.decode(toBinary(ServerMessageSchema, create(ServerMessageSchema, { message: { case: 'request', value } })))).toMatchObject({ type: 'request', method: 'chat.peek' });
  });

  it('reports a result that cannot be read', () => {
    const { server, toExtension } = introduced();
    toExtension({ type: 'request', id: '1', method: 'tabs.list', params: {} });
    const value = { id: '1', outcome: { case: 'payload' as const, value: new Uint8Array([255]) } };
    expect(server.decode(toBinary(ExtensionMessageSchema, create(ExtensionMessageSchema, { message: { case: 'response', value } })))).toEqual({
      type: 'response',
      id: '1',
      ok: false,
      error: "The browser's answer to tabs.list could not be read.",
    });
  });

  it('ignores answers to requests it did not send', () => {
    const { server, extension } = introduced();
    const value = { id: '9', outcome: { case: 'payload' as const, value: new Uint8Array() } };
    expect(server.decode(toBinary(ExtensionMessageSchema, create(ExtensionMessageSchema, { message: { case: 'response', value } })))).toBeUndefined();
    expect(() => extension.encode({ type: 'response', id: '9', ok: true, result: {} })).toThrow('No request 9');
  });
});
