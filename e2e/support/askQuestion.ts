import type { BrowserContext, Page } from 'playwright';
import { clickButton, POPOVER, popoverText } from './askPopover.ts';
import { extensionIsBefore, sleep } from './harness.ts';

export const ASKS_IN_A_WINDOW = !extensionIsBefore('0.9.0');

const WINDOW_PAGE = '/src/ask/index.html';
const DELIBERATE_AFTER_MS = 500;
const OPENS_WITHIN_MS = 10_000;

export type QuestionButton = 'cancel' | 'confirm';

export interface OpenQuestion {
  text(): Promise<string>;
  click(button: QuestionButton): Promise<void>;
  closed(): Promise<void>;
}

export const questionWindows = (context: BrowserContext) => context.pages().filter((page) => page.url().endsWith(WINDOW_PAGE));

export async function questionWindow(context: BrowserContext): Promise<Page> {
  const deadline = Date.now() + OPENS_WITHIN_MS;
  while (Date.now() < deadline) {
    for (const page of questionWindows(context)) {
      if (await page.locator('#actions').isVisible().catch(() => false)) return page;
    }
    await sleep(50);
  }
  throw new Error('The window with the question did not open.');
}

async function inWindow(context: BrowserContext): Promise<OpenQuestion> {
  const page = await questionWindow(context);
  return {
    text: () => page.locator('#question').innerText(),
    async click(button) {
      await page.locator(`#${button}`).hover();
      await sleep(DELIBERATE_AFTER_MS);
      await page.locator(`#${button}`).click();
    },
    async closed() {
      if (!page.isClosed()) await page.waitForEvent('close');
    },
  };
}

async function inPage(page: Page): Promise<OpenQuestion> {
  await page.locator(POPOVER).waitFor({ state: 'attached' });
  return {
    text: () => popoverText(page),
    click: (button) => clickButton(page, button),
    closed: () => page.locator(POPOVER).waitFor({ state: 'detached' }),
  };
}

export const openQuestion = (page: Page): Promise<OpenQuestion> => (ASKS_IN_A_WINDOW ? inWindow(page.context()) : inPage(page));
