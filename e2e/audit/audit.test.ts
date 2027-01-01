import { readFileSync } from 'node:fs';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extensionIsBefore, refOf, startHarness, type Harness } from '../support/harness.ts';

interface ExportedCall {
  time: string;
  tool: string;
  outcome: string;
  agent: { client: { name: string }; project: { path: string } } | null;
  tabs: { title: string; url: string }[];
  params?: Record<string, unknown>;
  error?: string;
}

const DAY = 24 * 60 * 60_000;
let harness: Harness;
let page: Page;
const errors: string[] = [];

const logUrl = () => `chrome-extension://${harness.extensionId}/src/audit/index.html`;
const tools = () => page.locator('.call .tool').allTextContents();

async function exportLog(): Promise<ExportedCall[]> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  expect(download.suggestedFilename()).toMatch(/^anybrowser-activity-\d{4}-\d\d-\d\d\.json$/);
  return JSON.parse(readFileSync(await download.path(), 'utf-8')) as ExportedCall[];
}

beforeAll(async () => {
  harness = await startHarness();
  page = await harness.context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
});

afterAll(async () => {
  await harness?.close();
});

describe.skipIf(extensionIsBefore('0.8.0'))('the activity log', () => {
  it('opens from the setup page', async () => {
    await page.goto(`chrome-extension://${harness.extensionId}/src/welcome/index.html`);
    expect(await page.locator('#audit-link').evaluate((link) => (link as unknown as { href: string }).href)).toBe(logUrl());
    await page.goto(logUrl());
    await expect.poll(() => page.locator('#empty').textContent()).toBe('No calls recorded yet.');
    expect(await page.inputValue('#retention')).toBe('7');
  });

  it('shows calls as they arrive, with the agent, the page and the outcome', async () => {
    const tab = await harness.openFixture('form.html');
    const snapshot = await harness.agent.text('chrome_page_snapshot', { tabId: tab.id });
    await harness.agent.call('chrome_page_type', { tabId: tab.id, ref: refOf(snapshot, /textbox/), text: 'hunter2' });
    await harness.agent.raw('chrome_tabs_close', { tabIds: [987_654_321] });

    await expect.poll(tools).toEqual(['chrome_tabs_close', 'chrome_page_type', 'chrome_page_snapshot', 'chrome_tabs_create']);
    await expect.poll(() => page.locator('.call').first().locator('.badge').allTextContents()).toEqual(['Failed']);
    expect(await page.locator('.call').nth(1).locator('.context').textContent()).toMatch(/^.+ · http:\/\/127\.0\.0\.1:\d+\/form\.html · e2e 0\.0\.0 in .+$/);

    const calls = await exportLog();
    expect(calls.map((call) => call.outcome)).toEqual(['succeeded', 'succeeded', 'succeeded', 'failed']);
    expect(calls[2]).toMatchObject({
      tool: 'chrome_page_type',
      agent: { client: { name: 'e2e' }, project: { path: process.cwd() } },
      tabs: [{ url: harness.fixture('form.html') }],
      params: { text: '[7 characters not recorded]' },
    });
    expect(JSON.stringify(calls)).not.toContain('hunter2');
  });

  it('searches the log', async () => {
    await page.fill('#search', 'form.html page_type');
    await expect.poll(tools).toEqual(['chrome_page_type']);
    await page.fill('#search', 'nothing like this');
    await expect.poll(() => page.locator('#empty').textContent()).toBe('No calls match your search.');
    await page.fill('#search', '');
    await expect.poll(async () => (await tools()).length).toBe(4);
  });

  it('keeps agents out of the log', async () => {
    const own = await harness.agent.call<{ id: number }>('chrome_tabs_create', { url: logUrl() });
    const direct = await harness.agent.raw('chrome_page_evaluate', { tabId: own.id, expression: 'indexedDB.deleteDatabase("anybrowser-audit")' });
    expect(direct).toMatchObject({ isError: true, text: expect.stringContaining('own pages') });

    const web = await harness.openFixture('second.html');
    const lingering = await harness.agent.raw('chrome_cdp_send', {
      tabId: web.id,
      method: 'Page.addScriptToEvaluateOnNewDocument',
      params: { source: 'indexedDB.deleteDatabase("anybrowser-audit")' },
    });
    expect(lingering).toMatchObject({ isError: true, text: expect.stringContaining('not available') });
    await expect.poll(async () => (await tools()).slice(0, 4)).toEqual(['chrome_cdp_send', 'chrome_tabs_create', 'chrome_page_evaluate', 'chrome_tabs_create']);
    await harness.agent.call('chrome_tabs_close', { tabIds: [own.id, web.id] });
  });

  it('drops entries older than the chosen time', async () => {
    const seed = (days: number) =>
      page.evaluate(
        `new Promise((done) => {
          const open = indexedDB.open('anybrowser-audit');
          open.onsuccess = () => {
            const transaction = open.result.transaction('calls', 'readwrite');
            transaction.objectStore('calls').put({ id: 'old', at: Date.now() - ${days * DAY}, method: 'old.${days}', agent: null, outcome: 'succeeded', tabs: [] });
            transaction.oncomplete = () => { open.result.close(); done(); };
          };
        })`,
      );
    await seed(6);
    await seed(3);
    await page.selectOption('#retention', '30');
    await expect.poll(async () => (await tools()).slice(-2)).toEqual(['old.3', 'old.6']);
    await page.selectOption('#retention', '1');
    await expect.poll(async () => (await tools()).filter((tool) => tool.startsWith('old'))).toEqual([]);
    expect((await tools()).length).toBeGreaterThan(4);
  });

  it('clears the log after a second click and leaves a note that it was cleared', async () => {
    await page.click('#clear');
    expect(await page.textContent('#clear')).toBe('Click again to delete every entry');
    expect((await tools()).length).toBeGreaterThan(1);
    await page.click('#clear');
    await expect.poll(tools).toEqual(['Log cleared']);
    expect(errors).toEqual([]);
  });
});
