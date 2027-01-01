import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Frame } from 'playwright';
import { LIVE_CONTROL_TOOL, LIVE_INPUT_TOOL, LIVE_POLL_TOOL, LIVE_VIEW_URI, WATCH_TOOL } from '@anybrowser/protocol';
import { openInAppHost, UI_CAPABILITIES, type AppHost } from '../support/appHost/host.ts';
import { extensionIsBefore, serverIsBefore, startAgent, startHarness, type Harness, type Tab } from '../support/harness.ts';

const LIVE_TOOLS = [WATCH_TOOL, LIVE_POLL_TOOL, LIVE_CONTROL_TOOL, LIVE_INPUT_TOOL];

describe.skipIf(extensionIsBefore('0.9.0') || serverIsBefore('0.9.0'))('the live view', () => {
  let harness: Harness;
  let host: AppHost;
  let view: Frame;
  let tabs: Tab[];

  const titleOf = async (tab: Tab) => (await harness.agent.call<Tab[]>('chrome_tabs_list')).find(({ id }) => id === tab.id)?.title;
  const pageTitle = (tab: Tab) => harness.context.pages().find((page) => page.url() === tab.url)!.title();
  const pictures = () => view.locator('.thumbnail img').evaluateAll((images) => images.map((image) => (image as unknown as { src: string }).src));

  async function clickInTab(x: number, y: number, clickCount = 1) {
    const box = (await view.locator('#picture').boundingBox())!;
    const size = await harness.context.pages().find((page) => page.url() === tabs[0]!.url)!.evaluate('({ width: innerWidth, height: innerHeight })') as { width: number; height: number };
    await host.page.mouse.click(box.x + (x / size.width) * box.width, box.y + (y / size.height) * box.height, { clickCount });
  }

  beforeAll(async () => {
    harness = await startHarness({ capabilities: UI_CAPABILITIES });
    tabs = [await harness.openFixture('live.html?a'), await harness.openFixture('live.html?b'), await harness.openFixture('live.html?c')];
    host = await openInAppHost(harness.agent, WATCH_TOOL);
    view = host.view;
  });

  afterAll(async () => {
    await host?.close();
    await harness?.close();
  });

  it('is offered only to apps that can show it', async () => {
    const offered = (await harness.agent.client.listTools()).tools.filter(({ name }) => LIVE_TOOLS.includes(name));
    expect(Object.fromEntries(offered.map(({ name, _meta }) => [name, (_meta!.ui as { visibility: string[] }).visibility]))).toEqual({
      [WATCH_TOOL]: ['model', 'app'],
      [LIVE_POLL_TOOL]: ['app'],
      [LIVE_CONTROL_TOOL]: ['app'],
      [LIVE_INPUT_TOOL]: ['app'],
    });
    expect((await harness.agent.client.listResources()).resources).toEqual([expect.objectContaining({ uri: LIVE_VIEW_URI, mimeType: 'text/html;profile=mcp-app' })]);

    const plain = await startAgent('plain');
    try {
      expect((await plain.client.listTools()).tools.filter(({ name }) => LIVE_TOOLS.includes(name))).toEqual([]);
      expect((await plain.raw(LIVE_CONTROL_TOOL, { controller: 'agent' })).isError).toBe(true);
    } finally {
      await plain.close();
    }
  });

  it('streams several tabs at once, including those in the background', async () => {
    await expect.poll(async () => (await pictures()).length).toBe(3);
    expect(await view.locator('.title').allTextContents()).toEqual(['Live fixture', 'Live fixture', 'Live fixture']);
    const before = await pictures();
    await expect.poll(async () => (await pictures()).filter((picture, index) => picture !== before[index]).length).toBe(3);
  });

  it('explains that clicking needs control', async () => {
    await view.locator('.tab').first().click();
    await view.locator('#picture[src]').waitFor();
    await view.locator('#picture').click();
    expect(await view.locator('#overlay-text').textContent()).toBe('Take over to click and type here.');
    expect(host.calls.filter(({ name }) => name === LIVE_INPUT_TOOL)).toEqual([]);
  });

  it('pauses agents while the user clicks and types, and lets them continue afterwards', async () => {
    await view.locator('#control').click();
    await expect.poll(() => view.locator('#status').textContent()).toBe('You have control. Agents are paused.');
    const paused = harness.agent.raw('chrome_tabs_list');

    await clickInTab(100, 60, 2);
    await expect.poll(() => pageTitle(tabs[0]!)).toBe('Pressed twice');
    await clickInTab(100, 140);
    await host.page.keyboard.type('Hello wörld');
    await host.page.keyboard.press('Backspace');
    await host.page.keyboard.press('Enter');
    await expect.poll(() => pageTitle(tabs[0]!)).toBe('Sent Hello wörl');

    await view.locator('#control').click();
    expect(await paused).toMatchObject({ isError: true, text: expect.stringContaining('until just now') });
    expect(await titleOf(tabs[0]!)).toBe('Sent Hello wörl');
  });

  it('scrolls the tab', async () => {
    await view.locator('#control').click();
    await expect.poll(() => view.locator('#control').textContent()).toBe('Hand back');
    await view.locator('#picture').hover();
    await host.page.mouse.wheel(0, 400);
    await expect.poll(() => harness.context.pages().find((page) => page.url() === tabs[0]!.url)!.evaluate('scrollY')).toBeGreaterThan(200);
  });

  it('lets the user hand back from the side panel when the view is gone', async () => {
    const panel = await harness.context.newPage();
    await panel.goto(`chrome-extension://${harness.extensionId}/src/sidepanel/index.html`);
    await panel.locator('#take-over').waitFor();
    expect(await panel.textContent('#take-over span')).toBe('You have control. Agents are paused.');
    await panel.click('#hand-back');
    await panel.locator('#take-over').waitFor({ state: 'hidden' });
    await expect.poll(() => view.locator('#control').textContent()).toBe('Take over');
    await panel.close();
  });

  it('fills the side panel of the app and removes closed tabs', async () => {
    await view.locator('#expand').click();
    await expect.poll(() => view.locator('body').getAttribute('data-display')).toBe('fullscreen');
    await view.locator('#all-tabs').click();
    await harness.agent.call('chrome_tabs_close', { tabIds: [tabs[2]!.id] });
    await expect.poll(() => view.locator('.tab').count()).toBe(2);
  });
});
