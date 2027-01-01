import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Tab } from '../support/harness.ts';
import { startFirefoxHarness, type FirefoxHarness } from '../support/firefox/harness.ts';

const SETUP_PAGE = 'src/welcome/index.html';
const LOG_PAGE = 'src/audit/index.html';
const NO_SUCH_TAB = 987_654_321;

let harness: FirefoxHarness;

const textsOf = (selector: string) =>
  harness.evaluateInExtensionPage<string[]>(LOG_PAGE, `[...document.querySelectorAll(${JSON.stringify(selector)})].map((element) => element.textContent)`);
const tools = () => textsOf('.call .tool');
const clickClear = () => harness.evaluateInExtensionPage<string>(LOG_PAGE, `(document.querySelector('#clear').click(), document.querySelector('#clear').textContent)`);

beforeAll(async () => {
  harness = await startFirefoxHarness();
});

afterAll(async () => {
  await harness?.close();
});

describe('the activity log in Firefox', () => {
  it('is linked from the setup page that opens on install', async () => {
    await expect
      .poll(() => harness.evaluateInExtensionPage<string>(SETUP_PAGE, `document.querySelector('#audit-link').href`).catch((error: Error) => error.message))
      .toBe(`${harness.origin}/${LOG_PAGE}`);
  });

  it('records calls under their Firefox names, with the page and the outcome', async () => {
    await harness.openFixture('form.html');
    await harness.agent.raw('firefox_tabs_close', { tabIds: [NO_SUCH_TAB] });
    await harness.agent.call<Tab>('firefox_tabs_create', { url: `${harness.origin}/${LOG_PAGE}` });

    await expect.poll(tools).toEqual(['firefox_tabs_create', 'firefox_tabs_close', 'firefox_tabs_create']);
    expect(await textsOf('.call .badge')).toEqual(['Failed']);
    expect((await textsOf('.call .context')).at(-1)).toContain(harness.fixture('form.html'));
  });

  it('shows a call that arrives while the page is open', async () => {
    await harness.agent.call('firefox_windows_list');
    await expect.poll(async () => (await tools())[0]).toBe('firefox_windows_list');
  });

  it('clears the log after a second click and leaves a note that it was cleared', async () => {
    expect(await clickClear()).toBe('Click again to delete every entry');
    await clickClear();
    await expect.poll(tools).toEqual(['Log cleared']);
  });
});
