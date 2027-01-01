import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { ClientCapabilities } from '@modelcontextprotocol/sdk/types.js';
import { LIVE_CONTROL_TOOL, LIVE_INPUT_TOOL, LIVE_POLL_TOOL, LIVE_VIEW_URI, PROTOCOL_VERSION, WATCH_TOOL, type HelloMessage } from '@anybrowser/protocol';
import type { BridgeStatus, ExtensionBridge } from './bridge.ts';
import { canShowViews, UI_CAPABILITIES } from './live.ts';
import { createMcpServer } from './mcp.ts';

const closers: Array<() => Promise<void>> = [];
afterEach(async () => void (await Promise.all(closers.splice(0).map((close) => close()))));

const chrome: HelloMessage = { type: 'hello', protocolVersion: PROTOCOL_VERSION, extensionVersion: '1.0.0', userAgent: 'test', browser: 'chrome', instanceId: 'aaaa1111', label: 'Chrome' };
const update = { cursor: 5, controller: 'agent', tabs: [{ id: 7, title: 'Docs', url: 'https://example.com/', picture: 'streaming', agent: 'codex' }], frames: [] };

async function connect(capabilities: ClientCapabilities, request: (...args: unknown[]) => Promise<unknown> = async () => update) {
  const status = (): BridgeStatus => ({ state: 'connected', role: 'host', port: 17373, browsers: [chrome] });
  const bridge = { status, request: vi.fn(request), ready: async () => {} };
  const server = createMcpServer(bridge as unknown as ExtensionBridge, '1.2.3');
  const client = new Client({ name: 'live-test', version: '0.0.0' }, { capabilities });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  closers.push(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const { content, isError = false } = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return { texts: content.map(({ text }) => text), isError };
  };
  return { client, bridge, call };
}

const viewTools = async (client: Client) => (await client.listTools()).tools.filter(({ _meta }) => _meta?.ui);

describe('the live view', () => {
  it('is offered only to apps that can show it', async () => {
    const plain = await connect({});
    expect(await viewTools(plain.client)).toEqual([]);
    expect((await plain.client.listResources()).resources).toEqual([]);
    expect((await plain.call(LIVE_CONTROL_TOOL, { controller: 'user' })).isError).toBe(true);
    expect(plain.bridge.request).not.toHaveBeenCalled();

    const { client } = await connect(UI_CAPABILITIES);
    expect((await viewTools(client)).map(({ name, _meta }) => [name, _meta!.ui])).toEqual([
      [WATCH_TOOL, { resourceUri: LIVE_VIEW_URI, visibility: ['model', 'app'] }],
      ...[LIVE_POLL_TOOL, LIVE_CONTROL_TOOL, LIVE_INPUT_TOOL].map((name) => [name, { resourceUri: LIVE_VIEW_URI, visibility: ['app'] }]),
    ]);
  });

  it('recognises apps that can show it', () => {
    const ui = (settings: object) => canShowViews({ extensions: { 'io.modelcontextprotocol/ui': settings } });
    expect([ui({}), ui({ mimeTypes: ['text/html;profile=mcp-app'] }), ui({ mimeTypes: ['text/plain'] }), canShowViews({}), canShowViews(undefined)]).toEqual([true, true, false, false, false]);
  });

  it('is one page that loads nothing from elsewhere', async () => {
    const { client } = await connect(UI_CAPABILITIES);
    const { contents } = await client.readResource({ uri: LIVE_VIEW_URI });
    expect(contents[0]).toMatchObject({ mimeType: 'text/html;profile=mcp-app', _meta: { ui: { preferredDisplayMode: 'fullscreen' } } });
    const html = (contents[0] as { text: string }).text;
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).not.toMatch(/(src|href)="http|@import|url\(/);
  });

  it('tells the agent which tabs it shows', async () => {
    const { bridge, call } = await connect(UI_CAPABILITIES);
    const { texts } = await call(WATCH_TOOL, { tabIds: [7] });
    expect(texts[0]).toMatch(/^Browser instance: aaaa1111/);
    expect(JSON.parse(texts[1]!)).toEqual({ instance: 'aaaa1111', controller: 'agent', tabs: [{ id: 7, title: 'Docs', url: 'https://example.com/' }], note: expect.any(String) });
    expect(bridge.request).toHaveBeenCalledWith('chrome', 'live.watch', { viewer: expect.any(String), waitMs: 0, tabIds: [7] }, undefined, 'aaaa1111');
  });

  it('passes the view on to the instance it shows', async () => {
    const { bridge, call } = await connect(UI_CAPABILITIES);
    expect(JSON.parse((await call(LIVE_POLL_TOOL, { instance: 'bbbb2222', viewer: 'v', after: 4, waitMs: 100 })).texts[0]!)).toEqual(update);
    expect(bridge.request).toHaveBeenLastCalledWith('chrome', 'live.watch', { viewer: 'v', after: 4, waitMs: 100 }, undefined, 'bbbb2222');
    await call(LIVE_INPUT_TOOL, { tabId: 7, events: [{ type: 'text', text: 'Hi' }] });
    expect(bridge.request).toHaveBeenLastCalledWith('chrome', 'live.input', { tabId: 7, events: [{ type: 'text', text: 'Hi' }] }, undefined, undefined);
  });

  it('reports what went wrong in the browser', async () => {
    const { call } = await connect(UI_CAPABILITIES, async () => Promise.reject(new Error('Gone')));
    expect(await call(WATCH_TOOL)).toEqual({ isError: true, texts: ['Gone'] });
    expect(await call(LIVE_CONTROL_TOOL, { controller: 'user' })).toEqual({ isError: true, texts: ['Gone'] });
  });
});
