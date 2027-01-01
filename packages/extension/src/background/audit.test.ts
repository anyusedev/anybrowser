import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentInfo } from '@anybrowser/protocol';
import { AuditLog, retentionDays, tabIdsIn, withoutTypedText, type AuditBrowser, type AuditEntry } from './audit.ts';

const DAY = 24 * 60 * 60_000;
const NOW = 100 * DAY;
const agent: AgentInfo = { serverVersion: '1.0.0', client: { name: 'claude-code', version: '2.0.0' }, sessionId: 's1', project: { name: 'shop', path: '/code/shop' } };

const tabs = [
  { id: 1, windowId: 10, title: 'Bank', url: 'https://bank.example/', incognito: false },
  { id: 2, windowId: 10, title: 'Mail', url: 'https://mail.example/', incognito: false },
  { id: 3, windowId: 20, title: 'Secret', url: 'https://secret.example/', incognito: true },
] as unknown as chrome.tabs.Tab[];

function setup({ focused = 10, browser = {} }: { focused?: number; browser?: Partial<AuditBrowser> } = {}) {
  const writes: AuditEntry[] = [];
  const deleteBefore = vi.fn(async () => undefined);
  const onChange = vi.fn();
  let time = NOW;
  const log = new AuditLog({
    store: { put: async (entry) => void writes.push(structuredClone(entry)), deleteBefore },
    browser: {
      getTab: async (id) => {
        const tab = tabs.find((candidate) => candidate.id === id);
        if (!tab) throw new Error(`No tab with id: ${id}.`);
        return tab;
      },
      windowTabs: async (windowId) => tabs.filter((tab) => tab.windowId === windowId),
      windows: async () => [10, 20].map((id) => ({ id, focused: id === focused, incognito: id === 20 })) as chrome.windows.Window[],
      ...browser,
    },
    retentionDays: async () => 7,
    onChange,
    now: () => time,
    newId: () => 'entry',
  });
  const record = async (method: string, params: unknown, run: () => unknown = () => null) => {
    const outcome = await log.record({ method, params, agent }, async () => run()).catch((error: unknown) => error);
    await vi.waitFor(() => undefined);
    return outcome;
  };
  return { log, writes, record, deleteBefore, onChange, advance: (ms: number) => (time += ms) };
}

afterEach(() => vi.restoreAllMocks());

describe('AuditLog', () => {
  it('records who called what on which page before the call runs, then how it ended', async () => {
    const { record, writes, advance, onChange } = setup();
    const result = await record('page.click', { tabId: 1, ref: 'e4' }, () => {
      expect(writes).toEqual([
        {
          id: 'entry',
          at: NOW,
          method: 'page.click',
          agent,
          outcome: 'unfinished',
          tabs: [{ id: 1, title: 'Bank', url: 'https://bank.example/' }],
          params: { tabId: 1, ref: 'e4' },
        },
      ]);
      advance(40);
      return { clicked: true };
    });
    expect(result).toEqual({ clicked: true });
    expect(writes[1]).toEqual({ ...writes[0], outcome: 'succeeded', durationMs: 40, resultLength: '{"clicked":true}'.length });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('records the error of a failed or unknown call and passes it on', async () => {
    const { record, writes } = setup();
    const error = await record('steal.everything', { tabId: 99 }, () => {
      throw new Error('Unknown method: steal.everything');
    });
    expect(error).toEqual(new Error('Unknown method: steal.everything'));
    expect(writes.at(-1)).toMatchObject({ method: 'steal.everything', outcome: 'failed', error: 'Unknown method: steal.everything', tabs: [{ id: 99 }] });
  });

  it('records the tab a call opened, and the tabs a closed window held', async () => {
    const { record, writes } = setup();
    await record('tabs.create', { url: 'evil.example' }, () => ({ id: 7, title: 'Evil', url: 'https://evil.example/' }));
    expect(writes.at(-1)!.tabs).toEqual([{ id: 7, title: 'Evil', url: 'https://evil.example/' }]);
    await record('windows.remove', { windowId: 10 });
    expect(writes.at(-1)!.tabs.map((tab) => tab.title)).toEqual(['Bank', 'Mail']);
  });

  it('never records what a call returned, only its length', async () => {
    const { record, writes } = setup();
    await record('page.snapshot', { tabId: 1 }, () => 'balance 1234');
    expect(JSON.stringify(writes)).not.toContain('1234');
    expect(writes.at(-1)!.resultLength).toBe('"balance 1234"'.length);
  });

  it('leaves out addresses, parameters and errors in private windows', async () => {
    const { record, writes } = setup();
    await record('tabs.navigate', { tabId: 3, to: 'https://secret.example/next' }, () => {
      throw new Error('https://secret.example/next failed');
    });
    await record('windows.create', { incognito: true, url: 'https://secret.example/' });
    await record('tabs.create', { windowId: 20, url: 'https://secret.example/' }, () => ({ id: 8, title: 'Secret', url: 'https://secret.example/' }));
    expect(JSON.stringify(writes)).not.toMatch(/secret/i);
    expect(writes.every((entry) => entry.private)).toBe(true);
    expect(writes[1]).toMatchObject({ outcome: 'failed', tabs: [{ id: 3, private: true }] });
  });

  it('treats a call without a window as private only while a private window has the focus', async () => {
    const privateFocus = setup({ focused: 20 });
    await privateFocus.record('search.query', { text: 'secret' });
    expect(privateFocus.writes.at(-1)).toMatchObject({ private: true });
    const normalFocus = setup();
    await normalFocus.record('search.query', { text: 'shoes' });
    expect(normalFocus.writes.at(-1)).toMatchObject({ params: { text: 'shoes' } });
  });

  it('keeps the details of ordinary tabs when a call also names a private one', async () => {
    const { record, writes } = setup();
    await record('tabs.close', { tabIds: [1, 3] });
    expect(writes.at(-1)).toMatchObject({ params: { tabIds: [1, 3] }, tabs: [{ id: 1, title: 'Bank' }, { id: 3, private: true }] });
    expect(writes.at(-1)).not.toHaveProperty('private');
  });

  it('records polling only when it brought something back or failed', async () => {
    const { record, writes } = setup();
    await record('ask.wait', { askId: 'a' }, () => ({ answer: 'pending' }));
    await record('chat.receive', {}, () => ({ messages: [] }));
    await record('chat.peek', {}, () => ({ unread: 0 }));
    await record('live.watch', { viewer: 'v' }, () => ({ frames: [{ data: 'x' }] }));
    await record('live.input', { tabId: 1, events: [] }, () => ({ delivered: 1 }));
    expect(writes).toEqual([]);
    await record('ask.wait', { askId: 'a' }, () => ({ answer: 'confirmed' }));
    await record('chat.receive', {}, () => ({ messages: [{ text: 'my reply' }] }));
    await record('chat.peek', {}, () => {
      throw new Error('gone');
    });
    expect(writes.map(({ method, outcome, answer }) => [method, outcome, answer])).toEqual([
      ['ask.wait', 'succeeded', 'confirmed'],
      ['chat.receive', 'succeeded', undefined],
      ['chat.peek', 'failed', undefined],
    ]);
    expect(JSON.stringify(writes)).not.toContain('my reply');
  });

  it('cuts very long parameters and says how long they were', async () => {
    const { record, writes } = setup();
    await record('page.evaluate', { tabId: 1, expression: 'x'.repeat(200_000) });
    expect(writes[0]!.params).toMatch(/\[first 100000 of 2000\d\d characters\]$/);
  });

  it('still runs the call when the log or the browser lookup fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const broken = new AuditLog({
      store: { put: () => Promise.reject(new Error('full')), deleteBefore: () => Promise.reject(new Error('full')) },
      browser: { getTab: vi.fn(), windowTabs: vi.fn(), windows: () => Promise.reject(new Error('no windows')) },
      retentionDays: async () => 7,
    });
    await expect(broken.record({ method: 'tabs.create', params: {}, agent: null }, async () => 'done')).resolves.toBe('done');
    await broken.prune();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(3));
  });

  it('removes entries older than the chosen number of days', async () => {
    const { log, deleteBefore } = setup();
    await log.prune();
    expect(deleteBefore).toHaveBeenCalledWith(NOW - 7 * DAY);
  });
});

describe('retentionDays', () => {
  it('is 7 days unless one of the choices is stored', () => {
    expect(retentionDays(undefined)).toBe(7);
    expect(retentionDays(0)).toBe(7);
    expect(retentionDays('30')).toBe(7);
    expect(retentionDays(30)).toBe(30);
  });
});

describe('withoutTypedText', () => {
  it('replaces typed text with its length', () => {
    expect(withoutTypedText('page.type', { tabId: 1, text: 'hunter2', submit: true })).toEqual({ tabId: 1, text: '[7 characters not recorded]', submit: true });
    expect(withoutTypedText('page.pressKey', { tabId: 1, key: 'h' })).toEqual({ tabId: 1, key: '[1 characters not recorded]' });
    expect(withoutTypedText('cdp.send', { tabId: 1, method: 'Input.insertText', params: { text: 'hunter2' } })).toEqual({
      tabId: 1,
      method: 'Input.insertText',
      params: '[7 characters not recorded]',
    });
    expect(withoutTypedText('live.input', { tabId: 1, events: [{ type: 'text', text: 'hunter2' }] })).toEqual({ tabId: 1, events: 1 });
  });

  it('keeps everything else', () => {
    for (const [method, params] of [
      ['page.pressKey', { tabId: 1, key: 'Enter' }],
      ['cdp.send', { tabId: 1, method: 'Network.getCookies', params: {} }],
      ['page.evaluate', { tabId: 1, expression: 'document.cookie' }],
      ['page.type', null],
    ] as const) {
      expect(withoutTypedText(method, params)).toEqual(params);
    }
  });
});

describe('tabIdsIn', () => {
  it('finds every tab a call names, once', () => {
    expect(tabIdsIn({ tabId: 1 })).toEqual([1]);
    expect(tabIdsIn({ groups: [{ tabIds: [1, 2] }, { tabIds: [2, 3] }], ungroupTabIds: [4] })).toEqual([1, 2, 3, 4]);
    expect(tabIdsIn({ tabIds: 'all', tabId: '1' })).toEqual([]);
    expect(tabIdsIn(undefined)).toEqual([]);
  });
});
