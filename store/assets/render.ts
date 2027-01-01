import type { Browser, Page } from 'playwright';
import type { Size } from './frame.ts';

const SMALLEST_HEADLINE = 34;
const SMALLEST_SUBLINE = 19;

export interface StillOptions {
  html: string;
  size: Size;
  languageTag: string;
  file: string;
  scale?: number;
  omitBackground?: boolean;
}

export async function overflowingElements(page: Page) {
  return page.locator('[data-fit], [data-shrink]').evaluateAll((elements) =>
    elements
      .filter((element) => element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1)
      .map((element) => element.className || element.tagName.toLowerCase()),
  );
}

function shrinkCaptions(smallest: { headline: number; subline: number }) {
  for (const caption of document.querySelectorAll<HTMLElement>('[data-shrink]')) {
    const shrink = (selector: string, limit: number) => {
      const element = caption.querySelector<HTMLElement>(selector);
      if (!element) return;
      let size = parseFloat(getComputedStyle(element).fontSize);
      while (caption.scrollHeight > caption.clientHeight && size > limit) {
        size -= 1;
        element.style.fontSize = `${size}px`;
      }
    };
    shrink('h1', smallest.headline);
    shrink('.subline', smallest.subline);
  }
}

export async function openDocument(browser: Browser, options: { html: string; size: Size; languageTag: string; scale?: number }) {
  const context = await browser.newContext({ viewport: options.size, deviceScaleFactor: options.scale ?? 1, locale: options.languageTag, colorScheme: 'light' });
  const page = await context.newPage();
  await page.setContent(options.html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(shrinkCaptions, { headline: SMALLEST_HEADLINE, subline: SMALLEST_SUBLINE });
  return { page, close: () => context.close() };
}

export async function renderStill(browser: Browser, options: StillOptions) {
  const { page, close } = await openDocument(browser, options);
  try {
    const overflowing = await overflowingElements(page);
    await page.screenshot({ path: options.file, omitBackground: options.omitBackground });
    return overflowing;
  } finally {
    await close();
  }
}
