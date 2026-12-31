import { describe, expect, it, vi } from 'vitest';
import { refuseOwnPages } from './ownPages.ts';

const ORIGIN = 'chrome-extension://abc/';

const check = (method: string, params: unknown, tab: { url?: string; pendingUrl?: string }) => {
  const getTab = vi.fn(async () => tab);
  return { getTab, result: refuseOwnPages(method, params, { origin: ORIGIN, getTab }) };
};

describe('refuseOwnPages', () => {
  it('lets agents operate web pages', async () => {
    await expect(check('page.click', { tabId: 1 }, { url: 'https://example.com/' }).result).resolves.toBeUndefined();
    await expect(check('cdp.send', { tabId: 1, method: 'Page.enable' }, { url: 'https://example.com/' }).result).resolves.toBeUndefined();
  });

  it('refuses page tools on the pages of the extension, also while one is loading', async () => {
    await expect(check('page.evaluate', { tabId: 1 }, { url: `${ORIGIN}src/audit/index.html` }).result).rejects.toThrow(/own pages/);
    await expect(check('cdp.send', { tabId: 1, method: 'Runtime.evaluate' }, { url: 'https://example.com/', pendingUrl: `${ORIGIN}src/audit/index.html` }).result).rejects.toThrow(/own pages/);
  });

  it('refuses scripts that would follow the tab to a page of the extension', async () => {
    await expect(check('cdp.send', { tabId: 1, method: 'Page.addScriptToEvaluateOnNewDocument' }, { url: 'https://example.com/' }).result).rejects.toThrow(/not available/);
  });

  it('leaves invalid calls to the validation that follows', async () => {
    await expect(check('page.click', undefined, {}).result).resolves.toBeUndefined();
    await expect(check('page.click', { tabId: '1' }, {}).result).resolves.toBeUndefined();
  });

  it('leaves other tools and detaching alone', async () => {
    for (const method of ['tabs.close', 'cdp.detach']) {
      const { getTab, result } = check(method, { tabId: 1 }, { url: ORIGIN });
      await expect(result).resolves.toBeUndefined();
      expect(getTab).not.toHaveBeenCalled();
    }
  });
});
