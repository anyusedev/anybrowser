import { describe, expect, it } from 'vitest';
import type { AuditEntry } from '../background/audit.ts';
import { byDay, callView, daysLabel, exported, matcher, toolName } from './view.ts';

const entry: AuditEntry = {
  id: 'a',
  at: new Date(2026, 11, 31, 9, 5, 7).getTime(),
  method: 'page.click',
  agent: { serverVersion: '1.0.0', client: { name: 'claude-code', version: '2.0.0' }, project: { name: 'shop', path: '/code/shop' } },
  outcome: 'succeeded',
  tabs: [{ id: 1, title: 'Bank', url: 'https://bank.example/' }],
  params: { tabId: 1, ref: 'e4' },
};

describe('toolName', () => {
  it('uses the names agents and users see', () => {
    expect(toolName('page.click', 'chrome')).toBe('chrome_page_click');
    expect(toolName('tabs.list', 'safari')).toBe('safari_tabs_list');
    expect(toolName('ask.show', 'chrome')).toBe('browser_ask_user');
    expect(toolName('steal.everything', 'chrome')).toBe('steal.everything');
    expect(toolName('toString', 'chrome')).toBe('toString');
  });
});

describe('callView', () => {
  it('shows the tool, the agent and the page', () => {
    expect(callView(entry, 'chrome')).toMatchObject({
      key: 'a',
      day: 'Thursday, December 31, 2026',
      tool: 'chrome_page_click',
      context: 'Bank · https://bank.example/ · claude-code 2.0.0 in shop',
      badges: [],
    });
    expect(JSON.parse(callView(entry, 'chrome').details)).toEqual(exported(entry, 'chrome'));
  });

  it('marks failed, unfinished and private calls, and calls from an unknown agent', () => {
    const failed = callView({ ...entry, agent: null, outcome: 'failed', private: true, tabs: [{ id: 3, private: true }] }, 'chrome');
    expect(failed.badges.map((badge) => badge.text)).toEqual(['Private window', 'Failed']);
    expect(failed.context).toBe('Unknown agent');
    expect(callView({ ...entry, outcome: 'unfinished' }, 'chrome').badges).toEqual([{ kind: 'unfinished', text: 'Not finished' }]);
  });

  it('counts the other tabs of a call', () => {
    const several = { ...entry, tabs: [...entry.tabs, { id: 2, title: 'Mail', url: 'https://mail.example/' }, { id: 3, title: 'News', url: 'https://news.example/' }] };
    expect(callView(several, 'chrome').context).toMatch(/^Bank · https:\/\/bank\.example\/ · \+2 · /);
  });

  it('shows when the log was cleared', () => {
    expect(callView({ ...entry, method: 'log.cleared', agent: null, tabs: [] }, 'chrome')).toMatchObject({ tool: 'Log cleared', context: '' });
  });
});

describe('matcher', () => {
  it('needs every word, anywhere in the entry, in any case', () => {
    expect(matcher('', 'chrome')(entry)).toBe(true);
    expect(matcher('BANK.example claude-code', 'chrome')(entry)).toBe(true);
    expect(matcher('chrome_page_click', 'chrome')(entry)).toBe(true);
    expect(matcher('bank mail', 'chrome')(entry)).toBe(false);
  });
});

describe('byDay', () => {
  it('groups calls under the day they were made, in order', () => {
    const views = [entry, { ...entry, id: 'b' }, { ...entry, id: 'c', at: entry.at - 24 * 60 * 60_000 }].map((call) => callView(call, 'chrome'));
    expect(byDay(views).map(({ day, calls }) => [day, calls.map((call) => call.key)])).toEqual([
      ['Thursday, December 31, 2026', ['a', 'b']],
      ['Wednesday, December 30, 2026', ['c']],
    ]);
  });
});

describe('daysLabel', () => {
  it('spells out the number of days', () => {
    expect([1, 7].map(daysLabel)).toEqual(['1 day', '7 days']);
  });
});
