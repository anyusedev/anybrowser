import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SERVER_PACKAGE } from '@anybrowser/protocol';
import { BUILT_SERVER_ENTRY, RELEASED_SERVER_VERSION, SERVER_ENTRY, startAgent, startHarness, type Agent, type Harness, type Tab } from '../support/harness.ts';

const PUBLISHED_VERSION = '999.0.0';
const PUBLISHED_NAMES = [SERVER_PACKAGE, 'agent-browser-bridge-mcp'];
const FIRST_UPDATE_CHECK_MS = 60_000;

let harness: Harness;
let launched: Agent;
let registry: Server;
let bin: string;
const startedWith = () => join(bin, 'started-with');

function fakeNpx() {
  const npx = join(bin, 'npx');
  writeFileSync(npx, `#!/bin/sh\necho "$@" >> '${startedWith()}'\nexec '${process.execPath}' '${BUILT_SERVER_ENTRY}'\n`);
  chmodSync(npx, 0o755);
}

beforeAll(async () => {
  bin = mkdtempSync(join(tmpdir(), 'anybrowser-e2e-npx-'));
  fakeNpx();
  registry = createServer((_request, response) => response.setHeader('content-type', 'application/json').end(JSON.stringify({ version: PUBLISHED_VERSION })));
  await new Promise<void>((done) => registry.listen(0, '127.0.0.1', done));
  harness = await startHarness();
  await harness.agent.close();
  launched = await startAgent('e2e-launched', '0.0.0', {
    entry: SERVER_ENTRY,
    env: {
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      npm_config_registry: `http://127.0.0.1:${(registry.address() as AddressInfo).port}/`,
    },
  });
});

afterAll(async () => {
  await launched?.close().catch(() => {});
  await harness?.close();
  registry?.close();
  if (bin) rmSync(bin, { recursive: true, force: true });
});

describe.runIf(RELEASED_SERVER_VERSION)('a released server updating itself during a session', () => {
  it('switches to this server without interrupting the agent', { timeout: FIRST_UPDATE_CHECK_MS * 2 }, async () => {
    await launched.waitUntilConnected();
    const opened = await launched.call<Tab>('chrome_tabs_create', { url: harness.fixture('second.html') });
    const before = new Set((await launched.client.listTools()).tools.map((tool) => tool.name));
    let toolsChanged = false;
    launched.client.fallbackNotificationHandler = async ({ method }) => {
      toolsChanged ||= method === 'notifications/tools/list_changed';
    };

    await expect.poll(() => existsSync(startedWith()), { timeout: FIRST_UPDATE_CHECK_MS + 15_000, interval: 500 }).toBe(true);
    await expect.poll(() => toolsChanged, { timeout: 15_000 }).toBe(true);
    expect(PUBLISHED_NAMES.map((name) => `-y ${name}@${PUBLISHED_VERSION}`)).toContain(readFileSync(startedWith(), 'utf-8').trim());

    expect((await launched.call<Tab[]>('chrome_tabs_list')).map((tab) => tab.id)).toContain(opened.id);
    const after = new Set((await launched.client.listTools()).tools.map((tool) => tool.name));
    expect([...before].filter((name) => !after.has(name))).toEqual([]);
  });
});
