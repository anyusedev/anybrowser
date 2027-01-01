import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BrowserContext } from 'playwright';
import { NAME_INSTANCE_TOOL } from '@anybrowser/protocol';
import {
  BUILT_EXTENSION_VERSION,
  createProfile,
  createTestBridge,
  launchChromium,
  RELEASED_EXTENSION_VERSION,
  removeProfile,
  removeTestBridge,
  startAgent,
  testBridge,
  updateToBuiltExtension,
  type Agent,
  type TestBridge,
} from '../support/harness.ts';

let agent: Agent;
let bridge: TestBridge;
let profile: string;
let context: BrowserContext;

beforeAll(async () => {
  bridge = await createTestBridge({ port: (await testBridge()).port });
  profile = createProfile();
  agent = await startAgent();
  context = await launchChromium(profile, bridge.extensionDir);
});

afterAll(async () => {
  await agent?.close().catch(() => {});
  await context?.close().catch(() => {});
  if (profile) removeProfile(profile);
  if (bridge) removeTestBridge(bridge);
});

describe.runIf(RELEASED_EXTENSION_VERSION)('updating the released extension to this one', () => {
  it('keeps the profile, its name and its connection', async () => {
    const [installed] = (await agent.waitUntilConnected()).browsers;
    expect(installed!.extensionVersion).toBe(RELEASED_EXTENSION_VERSION);
    await agent.call(NAME_INSTANCE_TOOL, { browser: 'chrome', instance: installed!.instanceId, name: 'Work' });

    await context.close();
    await updateToBuiltExtension(bridge);
    context = await launchChromium(profile, bridge.extensionDir);

    const connectedVersion = async () => (await agent.waitUntilConnected()).browsers[0]!.extensionVersion;
    await expect.poll(connectedVersion, { timeout: 20_000 }).toBe(BUILT_EXTENSION_VERSION);
    expect((await agent.waitUntilConnected()).browsers[0]).toMatchObject({ instanceId: installed!.instanceId, name: 'Work' });
    expect((await agent.raw('chrome_windows_list', { instance: 'work' })).isError).toBe(false);
  });
});
