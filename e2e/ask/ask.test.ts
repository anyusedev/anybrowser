import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright';
import { ASK_USER_TOOL } from '@anybrowser/protocol';
import { ASKS_IN_A_WINDOW, openQuestion, questionWindow, questionWindows } from '../support/askQuestion.ts';
import { startHarness, type Harness, type Tab, type ToolResult } from '../support/harness.ts';

interface Answer {
  answer: string;
  tab: { id: number; url: string };
  next: string;
}

let harness: Harness;
let opened = 0;

beforeAll(async () => {
  harness = await startHarness({ agentName: 'e2e-agent' });
});

afterAll(async () => {
  await harness?.close();
});

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function openPage(): Promise<{ tab: Tab; page: Page }> {
  const tab = await harness.openFixture(`form.html?ask=${++opened}`);
  for (let tries = 0; tries < 50; tries++) {
    const page = harness.context.pages().find((candidate) => candidate.url() === tab.url);
    if (page) return { tab, page };
    await sleep(100);
  }
  throw new Error(`No page for ${tab.url}`);
}

const ask = (args: Record<string, unknown>) => harness.agent.call<Answer>(ASK_USER_TOOL, { browser: 'chrome', ...args });

describe('asking the user', () => {
  it('shows the question and returns confirmed when the user clicks the confirm button', async () => {
    const { tab, page } = await openPage();
    const answer = ask({ tabId: tab.id, title: 'Submit the form?', message: 'This sends your name to the fixture.', confirmLabel: 'Submit' });

    const question = await openQuestion(page);
    const text = await question.text();
    expect(text).toContain('e2e-agent asks');
    expect(text).toContain('Submit the form?');
    expect(text).toContain('This sends your name to the fixture.');
    await question.click('confirm');

    const result = await answer;
    expect(result.answer).toBe('confirmed');
    expect(result.tab).toMatchObject({ id: tab.id, url: tab.url });
    expect(result.next).toMatch(/Go ahead/);
    await question.closed();
  });

  it('asks in the active tab when no tabId is given and returns cancelled', async () => {
    const { tab, page } = await openPage();
    const answer = ask({ message: 'Delete the draft?' });

    await (await openQuestion(page)).click('cancel');

    const result = await answer;
    expect(result.answer).toBe('cancelled');
    expect(result.tab.id).toBe(tab.id);
  });

  it('brings the tab to the front', async () => {
    const { tab } = await openPage();
    const other = await harness.openFixture('second.html');
    expect(other.active).toBe(true);
    const answer = ask({ tabId: tab.id, message: 'Continue here?', timeoutSeconds: 1 });

    await sleep(300);
    const [active] = await harness.agent.call<Tab[]>('chrome_tabs_list', { active: true, windowId: tab.windowId });
    expect(active?.id).toBe(tab.id);
    expect((await answer).answer).toBe('timeout');
  });

  it('returns navigated when the page changes before the user answers', async () => {
    const { tab, page } = await openPage();
    const answer = ask({ tabId: tab.id, message: 'Go ahead?' });

    const question = await openQuestion(page);
    await harness.agent.call('chrome_tabs_navigate', { tabId: tab.id, to: harness.fixture('second.html') });

    expect((await answer).answer).toBe('navigated');
    await question.closed();
  });

  it('removes the question when nobody answers in time', async () => {
    const { tab, page } = await openPage();
    const answer = ask({ tabId: tab.id, message: 'Nobody will answer this', timeoutSeconds: 2 });
    const question = await openQuestion(page);

    expect((await answer).answer).toBe('timeout');
    await question.closed();
  });

  it('refuses a second question in a tab that is already asking', async () => {
    const { tab, page } = await openPage();
    const first = ask({ tabId: tab.id, message: 'First question' });
    const question = await openQuestion(page);

    const second = await harness.agent.raw(ASK_USER_TOOL, { browser: 'chrome', tabId: tab.id, message: 'Second question' });
    expect(second.isError).toBe(true);
    expect(second.text).toMatch(/already showing a question/);

    await question.click('confirm');
    expect((await first).answer).toBe('confirmed');
  });
});

describe.skipIf(!ASKS_IN_A_WINDOW)('an agent answering its own question', () => {
  const raw = (tool: string, args: Record<string, unknown>) => harness.agent.raw(tool, args);
  const cdp = (tabId: number, method: string, params: Record<string, unknown> = {}) => raw('chrome_cdp_send', { tabId, method, params });

  async function askAndFindWindow(timeoutSeconds = 20) {
    const { tab, page } = await openPage();
    const answer = ask({ tabId: tab.id, message: 'Delete everything?', timeoutSeconds });
    const shown = await questionWindow(harness.context);
    const tabs = await harness.agent.call<Tab[]>('chrome_tabs_list');
    const own = tabs.filter(({ url }) => url.endsWith('/src/ask/index.html')).at(-1)!;
    return { tab, page, answer, shown, own };
  }

  const refused = (result: ToolResult) => {
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/Agents cannot operate it/);
  };

  it('cannot read, click, type in or script the window with the question', async () => {
    const { answer, shown, own } = await askAndFindWindow();
    const box = (await shown.locator('#confirm').boundingBox())!;
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await shown.waitForTimeout(500);

    refused(await raw('chrome_page_snapshot', { tabId: own.id }));
    refused(await raw('chrome_page_click', { tabId: own.id, ...point }));
    refused(await raw('chrome_page_press_key', { tabId: own.id, key: 'Tab' }));
    refused(await raw('chrome_page_evaluate', { tabId: own.id, expression: 'document.getElementById("confirm").click()' }));
    refused(await cdp(own.id, 'Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point }));
    refused(await cdp(own.id, 'Runtime.evaluate', { expression: '1' }));

    await (await openQuestion(shown)).click('cancel');
    expect((await answer).answer).toBe('cancelled');
  });

  it('cannot move, close, copy or navigate the window with the question', async () => {
    const { answer, shown, own } = await askAndFindWindow();

    refused(await raw('chrome_windows_update', { windowId: own.windowId, left: 0, top: 0 }));
    refused(await raw('chrome_windows_remove', { windowId: own.windowId }));
    refused(await raw('chrome_tabs_close', { tabIds: [own.id] }));
    refused(await raw('chrome_tabs_duplicate', { tabId: own.id }));
    refused(await raw('chrome_tabs_navigate', { tabId: own.id, to: harness.fixture('second.html') }));

    await (await openQuestion(shown)).click('confirm');
    expect((await answer).answer).toBe('confirmed');
  });

  it('finds no question in the page to answer with the mouse, the keyboard or DevTools', async () => {
    const { tab, page, answer } = await askAndFindWindow(3);

    expect(await harness.agent.text('chrome_page_snapshot', { tabId: tab.id })).not.toMatch(/Delete everything|Confirm/);
    expect(await page.locator('anybrowser-ask').count()).toBe(0);
    await raw('chrome_page_press_key', { tabId: tab.id, key: 'Enter' });
    for (const method of ['Target.getTargets', 'Target.attachToTarget', 'Target.exposeDevToolsProtocol']) {
      expect((await cdp(tab.id, method, { targetId: 'any' })).text).toMatch(/Not allowed/);
    }

    expect((await answer).answer).toBe('timeout');
  });

  it('cannot answer from its own copy of the question page', async () => {
    const { answer, shown, own } = await askAndFindWindow();
    await raw('chrome_tabs_create', { url: own.url });

    await expect.poll(() => questionWindows(harness.context).length, { timeout: 5_000 }).toBe(1);
    expect(shown.isClosed()).toBe(false);

    await (await openQuestion(shown)).click('cancel');
    expect((await answer).answer).toBe('cancelled');
  });

  it('takes closing the window as a no', async () => {
    const { answer, shown } = await askAndFindWindow();
    await shown.close();
    expect((await answer).answer).toBe('cancelled');
  });
});
