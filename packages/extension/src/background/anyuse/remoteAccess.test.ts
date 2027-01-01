import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocketClient from 'ws';
import type { AgentInfo } from '@anybrowser/protocol';
import { FAKE_MCP_URL, startFakeAnyuse, type FakeAnyuse } from '../../test/fakeAnyuse.ts';
import type { DeviceKey, DeviceKeys } from './keyStore.ts';
import { ANYUSE_DEVICE_KEY, ANYUSE_PAIRING_KEY, RemoteAccess, type RemoteAccessDeps } from './remoteAccess.ts';
import type { AnyuseStatus } from './status.ts';

const TABS_LIST = 'anybrowser.browser.v1.TabsService/List';
const EVALUATE = 'anybrowser.browser.v1.PageService/Evaluate';

class BrowserLikeSocket extends WebSocketClient {
  constructor(url: string, protocols?: string | string[]) {
    super(url, protocols);
    this.on('error', () => {});
  }
}

const memoryArea = (items: Record<string, unknown> = {}) => ({
  items,
  get: async (key: string) => (key in items ? { [key]: structuredClone(items[key]) } : {}),
  set: async (next: Record<string, unknown>) => void Object.assign(items, structuredClone(next)),
  remove: async (key: string) => void delete items[key],
});

function memoryKeys(): DeviceKeys & { current?: DeviceKey } {
  const deviceKey = (publicKey: KeyObject, privateKey: KeyObject): DeviceKey => ({
    publicKey: publicKey.export({ format: 'jwk' }).x!,
    sign: async (text) => sign(null, Buffer.from(text), privateKey).toString('base64url'),
  });
  const keys: DeviceKeys & { current?: DeviceKey } = {
    async create() {
      const pair = generateKeyPairSync('ed25519');
      keys.current = deviceKey(pair.publicKey, pair.privateKey);
      return keys.current;
    },
    load: async () => keys.current,
    remove: async () => void (keys.current = undefined),
  };
  return keys;
}

let anyuse: FakeAnyuse;
let opened: RemoteAccess[] = [];

function browser(overrides: Partial<RemoteAccessDeps> = {}) {
  const statuses: AnyuseStatus[] = [];
  const pages: string[] = [];
  const calls: { method: string; params: unknown; agent: AgentInfo | null }[] = [];
  const local = memoryArea();
  const session = memoryArea();
  const keys = memoryKeys();
  const deps: RemoteAccessDeps = {
    url: anyuse.url,
    version: '9.9.9',
    dispatch: async (method, params, agent) => {
      calls.push({ method, params, agent });
      return method === 'tabs.list' ? [] : { value: 'done' };
    },
    keys,
    local: local as unknown as RemoteAccessDeps['local'],
    session: session as unknown as RemoteAccessDeps['session'],
    fetch: (...args) => fetch(...args),
    describe: async () => ({ name: 'Work', platform: 'darwin' }),
    openPage: (url) => pages.push(url),
    onStatus: (status) => statuses.push(status),
    ...overrides,
  };
  const start = (changes: Partial<RemoteAccessDeps> = {}) => {
    const remote = new RemoteAccess({ ...deps, ...changes });
    opened.push(remote);
    return remote;
  };
  return { remote: start(), start, statuses, pages, calls, local, session, keys };
}

async function paired(overrides?: Partial<RemoteAccessDeps>) {
  const created = browser(overrides);
  anyuse.outcome = 'approved';
  const link = anyuse.nextLink();
  await created.remote.connect();
  return { ...created, link: await link };
}

const state = (remote: RemoteAccess) => expect.poll(() => remote.status);

beforeEach(async () => {
  anyuse = await startFakeAnyuse();
  vi.stubGlobal('WebSocket', BrowserLikeSocket);
  vi.stubGlobal('chrome', { runtime: { getManifest: () => ({ version: '9.9.9' }), getURL: () => 'chrome-extension://test/' } });
});

afterEach(async () => {
  await Promise.all(opened.map((remote) => remote.disconnect()));
  opened = [];
  await anyuse.close();
  vi.unstubAllGlobals();
});

describe('pairing', () => {
  it('does nothing until the user asks for it', async () => {
    const { remote } = browser();
    await remote.resume();
    expect(remote.status).toEqual({ state: 'off' });
    expect(anyuse.pairRequests).toEqual([]);
  });

  it('shows the code, opens the approval page, and connects once approved', async () => {
    const { remote, pages, keys, session, local } = browser();
    await remote.connect();
    const approvalUrl = `${anyuse.url}/pair?code=ABCD-EFGH`;
    expect(remote.status).toEqual({ state: 'pairing', code: 'ABCD-EFGH', approvalUrl });
    expect(pages).toEqual([approvalUrl]);
    expect(anyuse.pairRequests).toEqual([{ publicKey: keys.current!.publicKey, name: 'Work', platform: 'darwin', kind: 'browser', api: 'anybrowser.bridge.v1' }]);

    anyuse.outcome = 'approved';
    await state(remote).toEqual({ state: 'connected', name: 'Work', mcpUrl: FAKE_MCP_URL });
    expect(session.items).not.toHaveProperty(ANYUSE_PAIRING_KEY);
    expect(local.items[ANYUSE_DEVICE_KEY]).toMatchObject({ name: 'Work', on: true });
  });

  it.each(['denied', 'expired'] as const)('forgets its key when the request is %s', async (outcome) => {
    const { remote, keys } = browser();
    await remote.connect();
    anyuse.outcome = outcome;
    await state(remote).toEqual({ state: 'off', problem: 'declined' });
    await expect.poll(() => keys.current).toBeUndefined();
  });

  it('can be cancelled, and stays off if it is approved afterwards', async () => {
    const { remote, keys } = browser();
    await remote.connect();
    await remote.disconnect();
    anyuse.outcome = 'approved';
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(remote.status).toEqual({ state: 'off' });
    expect(keys.current).toBeUndefined();
    expect(anyuse.links).toEqual([]);
  });

  it('starts again right after it was cancelled', async () => {
    const { remote } = browser();
    await remote.connect();
    await remote.disconnect();
    await remote.connect();
    anyuse.outcome = 'approved';
    await state(remote).toMatchObject({ state: 'connected' });
  });

  it('carries on after the service worker was stopped', async () => {
    const { remote, start } = browser({ describe: async () => ({ name: 'Work', platform: 'darwin' }) });
    await remote.connect();
    const restarted = start();
    await Promise.all([restarted.resume(), new Promise((resolve) => setTimeout(resolve, 20)).then(() => (anyuse.outcome = 'approved'))]);
    await state(restarted).toMatchObject({ state: 'connected' });
  });

  it('says when anyuse cannot be reached', async () => {
    const { remote } = browser({ fetch: async () => Promise.reject(new TypeError('Failed to fetch')) });
    await remote.connect();
    expect(remote.status).toEqual({ state: 'off', problem: 'unreachable' });
  });

  it('opens no page with another scheme than the server', async () => {
    const pairing = { code: 'ABCD-EFGH', secret: 's', url: 'javascript:alert(1)', expiresInMs: 1000, pollEveryMs: 10 };
    const { remote, pages } = browser({ fetch: async () => Response.json(pairing) });
    await remote.connect();
    expect(remote.status).toEqual({ state: 'off', problem: 'unreachable' });
    expect(pages).toEqual([]);
  });

  it('asks for an update when the browser cannot make the key', async () => {
    const { remote } = browser({ keys: { ...memoryKeys(), create: async () => Promise.reject(new Error('Unrecognized name.')) } });
    await remote.connect();
    expect(remote.status).toEqual({ state: 'off', problem: 'outdated' });
  });
});

describe('the connection', () => {
  it('says what it offers, without the local identity of the browser', async () => {
    const { link } = await paired();
    expect(link.hello).toMatchObject({ extensionVersion: '9.9.9', browser: 'chrome', services: ['anybrowser.browser.v1.TabsService', 'anybrowser.browser.v1.PageService'] });
    expect(link.hello.instanceId).toBeUndefined();
    expect(link.hello.name).toBeUndefined();
  });

  it('runs calls in the name of the agent, marked as from anyuse', async () => {
    const { link, calls } = await paired();
    expect(await link.call(TABS_LIST)).toEqual([]);
    expect(calls).toEqual([
      {
        method: 'tabs.list',
        params: expect.anything(),
        agent: { serverVersion: 'anyuse', client: { name: 'Claude', version: '' }, sessionId: 'grant-1', project: { name: 'anyuse', path: new URL(anyuse.url).host } },
      },
    ]);
  });

  it.each([
    ['anybrowser.chrome.v1.DebuggerService/SendCommand', { tabId: 1, method: 'Network.getAllCookies' }],
    ['anybrowser.chrome.v1.HistoryService/Search', { query: '' }],
    ['anybrowser.chrome.v1.BookmarksService/GetRecent', { limit: 1 }],
    ['anybrowser.browser.v1.InstanceService/SetName', { name: 'x' }],
    ['anybrowser.browser.v1.AskService/Cancel', { askId: 'x' }],
  ])('refuses %s, whatever the server asks', async (rpcName, params) => {
    const { link, calls } = await paired();
    await expect(link.call(rpcName, params)).rejects.toThrow('Unknown method');
    expect(calls).toEqual([]);
  });

  it('answers with an error when a result is too large, and stays connected', async () => {
    const { link } = await paired({ dispatch: async (method) => (method === 'tabs.list' ? [] : { value: 'x'.repeat(5 * 1024 * 1024) }) });
    await expect(link.call(EVALUATE, { tabId: 1, expression: '1' })).rejects.toThrow(/too large to send: 5\.0 MB, and at most 4\.0 MB/);
    expect(await link.call(TABS_LIST)).toEqual([]);
  });

  it('connects again when the server restarts', async () => {
    const { remote, link } = await paired();
    const next = anyuse.nextLink();
    link.socket.close(1012);
    await state(remote).toMatchObject({ state: 'connecting', name: 'Work' });
    await next;
    await state(remote).toMatchObject({ state: 'connected' });
  });
});

describe('turning it off', () => {
  it('closes at once, sends no answer to a running call, and stays off', async () => {
    let finish: (value: unknown) => void = () => {};
    const { remote, link, start } = await paired({ dispatch: () => new Promise((resolve) => (finish = resolve)) });
    const answered = vi.fn();
    void link.call(TABS_LIST).then(answered, answered);
    await expect.poll(() => String(finish)).toContain('native code');
    await remote.disconnect();
    finish([]);
    await expect.poll(() => anyuse.closeCodes).toEqual([4020]);
    expect(answered).not.toHaveBeenCalled();
    const restarted = start();
    await restarted.resume();
    expect(restarted.status).toEqual({ state: 'off' });
  });

  it('needs no new approval to connect again', async () => {
    const { remote } = await paired();
    await remote.disconnect();
    const next = anyuse.nextLink();
    await remote.connect();
    await next;
    expect(anyuse.pairRequests).toHaveLength(1);
  });

  it('wins when it arrives first in a service worker that just started', async () => {
    const { remote, start } = await paired();
    await remote.disconnect();
    await remote.connect();
    await state(remote).toMatchObject({ state: 'connected' });
    const connections = anyuse.links.length;
    const restarted = start();
    await Promise.all([restarted.resume(), restarted.disconnect()]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(restarted.status).toEqual({ state: 'off' });
    expect(anyuse.links).toHaveLength(connections);
  });
});

describe('when the server ends it', () => {
  it('forgets its key after the browser was removed', async () => {
    const { remote, link, keys, local } = await paired();
    link.socket.close(4003);
    await state(remote).toEqual({ state: 'off', problem: 'removed' });
    await expect.poll(() => keys.current).toBeUndefined();
    expect(local.items).not.toHaveProperty(ANYUSE_DEVICE_KEY);
  });

  it('stays off after a copy of the profile connected', async () => {
    const { remote, link, keys } = await paired();
    link.socket.close(4009);
    await state(remote).toEqual({ state: 'off', problem: 'replaced' });
    expect(keys.current).toBeDefined();
  });

  it('waits for an update when it is too old, and connects by itself after it', async () => {
    const { remote, link, start } = await paired();
    link.socket.close(4010);
    await state(remote).toEqual({ state: 'off', problem: 'outdated' });
    const sameVersion = start();
    await sameVersion.resume();
    expect(sameVersion.status).toEqual({ state: 'off', problem: 'outdated' });
    const updated = start({ version: '10.0.0' });
    await updated.resume();
    await state(updated).toMatchObject({ state: 'connected' });
  });
});
