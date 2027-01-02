import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extensionIsBefore, startHarness, type Harness } from '../support/harness.ts';
import { clickToolbarIcon } from '../support/toolbarIcon.ts';

let harness: Harness;
let pageUrl: string;

beforeAll(async () => {
  harness = await startHarness();
  pageUrl = (await harness.openFixture('form.html')).url;
  await Promise.all(setupPages().map((page) => page.close()));
});

afterAll(async () => {
  await harness?.close();
});

const worker = () => harness.context.serviceWorkers()[0]!;
const setupPages = () => harness.context.pages().filter((page) => page.url().includes('/src/welcome/'));
const openPanels = () => worker().evaluate<number>("chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }).then((contexts) => contexts.length)");
const letChromeOpenPanel = (openPanelOnActionClick: boolean) => worker().evaluate(`chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: ${openPanelOnActionClick} })`);
const clickIcon = () => clickToolbarIcon(harness.context, harness.extensionId, pageUrl);

describe.skipIf(extensionIsBefore('0.8.0'))('the toolbar icon', () => {
  it('opens the side panel, and closes it on the next click', async () => {
    await clickIcon();
    await expect.poll(openPanels).toBe(1);
    await clickIcon();
    await expect.poll(openPanels).toBe(0);
    expect(setupPages()).toEqual([]);
  });

  it.skipIf(extensionIsBefore('0.9.0'))('opens the side panel even when Chrome does not do it by itself', async () => {
    await letChromeOpenPanel(false);
    await clickIcon();
    await expect.poll(openPanels).toBe(1);
    expect(setupPages()).toEqual([]);
  });
});
