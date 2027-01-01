import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STATUS_TOOL } from '@anybrowser/protocol';
import { builtServer, RELEASED_SERVER_VERSION, startAgent, startHarness, type Agent, type BridgeStatus, type Harness, type Tab } from '../support/harness.ts';

let harness: Harness;
let released: Agent;
let built: Agent;

beforeAll(async () => {
  harness = await startHarness();
  released = harness.agent;
  built = await startAgent('e2e-built', '0.0.0', builtServer);
});

afterAll(async () => {
  await built?.close().catch(() => {});
  await released?.close().catch(() => {});
  await harness?.close();
});

const roleOf = async (agent: Agent) => (await agent.call<BridgeStatus>(STATUS_TOOL)).role;
const tabIds = async (agent: Agent) => (await agent.call<Tab[]>('chrome_tabs_list')).map((tab) => tab.id);

async function expectToServe(host: Agent, relay: Agent) {
  await expect.poll(() => roleOf(host), { timeout: 15_000 }).toBe('host');
  await expect.poll(() => roleOf(relay), { timeout: 15_000 }).toBe('relay');
  await Promise.all([host.waitUntilConnected(), relay.waitUntilConnected()]);
  const opened = await relay.call<Tab>('chrome_tabs_create', { url: harness.fixture('second.html') });
  expect(await tabIds(host)).toContain(opened.id);
  expect(await tabIds(relay)).toContain(opened.id);
}

describe.runIf(RELEASED_SERVER_VERSION)('agent sessions on the released server and on this one sharing a browser', () => {
  it('moves the browser to this server and keeps serving the released one through it', async () => {
    await expectToServe(built, released);
  });

  it('keeps serving the released server when this one ends', async () => {
    await built.close();
    await released.waitUntilConnected();
    expect(await tabIds(released)).not.toEqual([]);
    await expect.poll(() => roleOf(released), { timeout: 15_000 }).toBe('host');
    await released.waitUntilConnected();
    expect(await tabIds(released)).not.toEqual([]);
  });

  it('lets the released server join this one', async () => {
    await released.close();
    built = await startAgent('e2e-built-first', '0.0.0', builtServer);
    await built.waitUntilConnected();
    released = await startAgent('e2e-released-second');
    await expectToServe(built, released);
  });
});
