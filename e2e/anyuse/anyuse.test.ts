import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { BrowserContext, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ANYUSE_APP_ORIGIN, ANYUSE_ASK_INSTALLED } from '../../packages/extension/src/background/anyuse/webApp.ts';
import { FAKE_MCP_URL, startFakeAnyuse, type BrowserLink, type FakeAnyuse } from '../../packages/extension/src/test/fakeAnyuse.ts';
import {
  createExtensionForAnyuse,
  createProfile,
  launchChromium,
  RELEASED_EXTENSION_VERSION,
  removeProfile,
  removeTestBridge,
  serveFixtures,
  type Tab,
  type TestBridge,
} from '../support/harness.ts';

const TABS = 'anybrowser.browser.v1.TabsService';
const PAGE = 'anybrowser.browser.v1.PageService';

describe.skipIf(RELEASED_EXTENSION_VERSION)('the direct connection to anyuse', () => {
  let anyuse: FakeAnyuse;
  let bridge: TestBridge;
  let fixtures: Server;
  let context: BrowserContext;
  let setup: Page;
  let link: BrowserLink;
  const profile = createProfile();

  const worker = async () => context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker');
  const state = () => setup.getByTestId('anyuse-state').getAttribute('data-state');
  const connect = async () => {
    const next = anyuse.nextLink();
    await setup.getByTestId('anyuse-connect').click();
    return next;
  };

  async function launch() {
    context = await launchChromium(profile, bridge.extensionDir);
    const extensionId = new URL((await worker()).url()).host;
    setup = await context.newPage();
    await setup.goto(`chrome-extension://${extensionId}/src/welcome/index.html`);
  }

  beforeAll(async () => {
    anyuse = await startFakeAnyuse(200);
    fixtures = await serveFixtures();
    bridge = await createExtensionForAnyuse(anyuse.url);
    await launch();
  });

  afterAll(async () => {
    await context?.close();
    await anyuse?.close();
    fixtures?.close();
    if (bridge) removeTestBridge(bridge);
    removeProfile(profile);
  });

  it('tells the anyuse web app that it is installed, and no other website', async () => {
    const ask = async (url: string) => {
      const page = await context.newPage();
      await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: '<title>A website</title>' }));
      await page.goto(url);
      const answer = await page.evaluate(
        ([id, type]) => {
          const { chrome } = globalThis as { chrome?: { runtime?: { sendMessage(id: string, message: unknown): Promise<unknown> } } };
          return chrome?.runtime?.sendMessage(id!, { type: type! }) ?? 'nobody to ask';
        },
        [new URL(setup.url()).host, ANYUSE_ASK_INSTALLED],
      );
      await page.close();
      return answer;
    };
    expect(await ask(`${ANYUSE_APP_ORIGIN}/browsers`)).toEqual({ version: expect.stringMatching(/^\d+\.\d+\.\d+/), canConnect: true });
    expect(await ask('https://anyuse.dev/')).toBe('nobody to ask');
    expect(await ask('https://example.com/')).toBe('nobody to ask');
  });

  it('stays off until the user presses Connect, then shows the code and opens the approval page', async () => {
    expect(await state()).toBe('off');
    expect(anyuse.pairRequests).toEqual([]);
    await setup.getByTestId('anyuse-connect').click();
    await expect.poll(() => context.pages().map((page) => page.url())).toContain(`${anyuse.url}/pair?code=ABCD-EFGH`);
    await expect.poll(state).toBe('pairing');
    expect(await setup.getByTestId('anyuse-code').textContent()).toBe('ABCD-EFGH');
    expect(anyuse.pairRequests[0]).toMatchObject({ name: 'Chrome', kind: 'browser', api: 'anybrowser.bridge.v1' });
    expect([...anyuse.origins][0]).toMatch(/^chrome-extension:\/\//);
  });

  it('connects once approved, and says so on the page and the toolbar button', async () => {
    const next = anyuse.nextLink();
    anyuse.outcome = 'approved';
    link = await next;
    await expect.poll(state).toBe('connected');
    expect(await setup.textContent('#anyuse-mcp-url')).toBe(FAKE_MCP_URL);
    expect(await setup.locator('#anyuse-privacy').isVisible()).toBe(true);
    expect(await setup.locator('#local-privacy').isVisible()).toBe(false);
    const toolbar = await (await worker()).evaluate('Promise.all([chrome.action.getTitle({}), chrome.action.getBadgeText({})])');
    expect(toolbar).toEqual(['Connected to anyuse as Chrome', '↗']);
  });

  it('keeps a private key that nobody can read', async () => {
    const extractable = await (await worker()).evaluate(`(async () => {
      const settled = (request) => new Promise((resolve) => (request.onsuccess = () => resolve(request.result)));
      const database = await settled(indexedDB.open('anybrowser-anyuse'));
      const pair = await settled(database.transaction('keys').objectStore('keys').get('device'));
      database.close();
      return pair.privateKey.extractable;
    })()`);
    expect(extractable).toBe(false);
  });

  it('lets a remote agent work in a page, and records it in the activity log', async () => {
    const url = `http://127.0.0.1:${(fixtures.address() as AddressInfo).port}/form.html`;
    const { id: tabId } = (await link.call(`${TABS}/Create`, { url })) as Tab;
    expect(((await link.call(`${TABS}/List`)) as Tab[]).map((tab) => tab.url)).toContain(url);
    expect(await link.call(`${PAGE}/Snapshot`, { tabId })).toContain('[ref=');
    expect(await link.call(`${PAGE}/Evaluate`, { tabId, expression: '6 * 7' })).toMatchObject({ value: 42 });
    expect(JSON.stringify(await link.call(`${PAGE}/Screenshot`, { tabId, format: 'jpeg' })).length).toBeGreaterThan(1000);
    const log = await context.newPage();
    await log.goto(setup.url().replace('welcome', 'audit'));
    await expect.poll(() => log.locator('main').innerText()).toContain('in anyuse');
    await log.close();
  });

  it('refuses raw DevTools commands and browsing history', async () => {
    const [{ id: tabId }] = (await link.call(`${TABS}/List`)) as [Tab];
    await expect(link.call('anybrowser.chrome.v1.DebuggerService/SendCommand', { tabId, method: 'Network.getAllCookies' })).rejects.toThrow('Unknown method: cdp.send');
    await expect(link.call('anybrowser.chrome.v1.HistoryService/Search', { query: '' })).rejects.toThrow('Unknown method: history.search');
  });

  it('turns off at once, and connects again without a new approval', async () => {
    await setup.getByTestId('anyuse-disconnect').click();
    await expect.poll(() => anyuse.closeCodes).toEqual([4020]);
    expect(await state()).toBe('off');
    link = await connect();
    await expect.poll(state).toBe('connected');
    expect(anyuse.pairRequests).toHaveLength(1);
  });

  it('turns off when the user presses Cancel in the debugging bar', async () => {
    await (await worker()).evaluate("chrome.debugger.onDetach.dispatch({ tabId: 1 }, 'canceled_by_user')");
    await expect.poll(state).toBe('off');
    expect(anyuse.closeCodes).toEqual([4020, 4020]);
    link = await connect();
  });

  it('connects by itself after the browser restarts', async () => {
    const next = anyuse.nextLink();
    await context.close();
    await launch();
    await next;
    await expect.poll(state).toBe('connected');
  });
});
