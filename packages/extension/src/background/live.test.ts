import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_LIVE_FRAME_CHARACTERS, type LiveUpdate } from '@anybrowser/protocol';
import { LIVE_TABS_STORAGE_KEY, LiveView, VIEWER_LEASE_MS } from './live.ts';
import { TakeOver } from './takeOver.ts';

const ORIGIN = 'chrome-extension://own/';
const agent = { serverVersion: '1.0.0', client: { name: 'codex', version: '1' } };

interface Command {
  tabId: number;
  method: string;
  params: Record<string, unknown>;
}

function setUp(open: Record<number, Partial<chrome.tabs.Tab>> = { 1: {}, 2: {}, 3: {} }) {
  const stored: Record<string, unknown> = {};
  const storage = { get: async (key: string) => (key in stored ? { [key]: stored[key] } : {}), set: async (items: Record<string, unknown>) => void Object.assign(stored, items) };
  const commands: Command[] = [];
  const answers: Record<string, (command: Command) => unknown> = {
    'Page.getLayoutMetrics': () => ({ cssVisualViewport: { clientWidth: 1000, clientHeight: 500 } }),
    'Page.captureScreenshot': () => ({ data: 'still' }),
  };
  const takeOver = new TakeOver(storage);
  const live = new LiveView({
    tabs: {
      get: async (id) => {
        if (!open[id]) throw new Error(`No tab with id: ${id}.`);
        return { id, title: `Tab ${id}`, url: `https://example.com/${id}`, ...open[id] } as chrome.tabs.Tab;
      },
    },
    storage,
    takeOver,
    send: (async (tabId: number, method: string, params: Record<string, unknown> = {}) => {
      commands.push({ tabId, method, params });
      return answers[method]?.({ tabId, method, params }) ?? {};
    }) as never,
    isAttached: () => true,
    ownOrigin: ORIGIN,
  });
  const watch = (params: Record<string, unknown> = {}) => live.dispatch('live.watch', { viewer: 'v', ...params }) as Promise<LiveUpdate>;
  const use = (...ids: number[]) => Promise.all(ids.map((tabId) => live.whileUsing('page.click', { tabId }, agent as never, async () => undefined)));
  const paint = (tabId: number, data: string) => live.debuggerEvent({ tabId }, 'Page.screencastFrame', { data, sessionId: 7, metadata: { deviceWidth: 1000, deviceHeight: 500 } });
  const sent = (method: string) => commands.filter((command) => command.method === method);
  return { live, watch, use, paint, sent, commands, answers, stored, open, takeOver };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => void vi.useFakeTimers({ now: 1_789_000_000_000 }));
afterEach(() => void vi.useRealTimers());

describe('watching tabs', () => {
  it('shows the tabs that agents use, and no others', async () => {
    const { live, watch, use } = setUp();
    await use(2);
    await live.whileUsing('tabs.create', { url: 'x' }, agent as never, async () => ({ id: 3 }));
    await live.whileUsing('tabs.close', { tabIds: [1] }, agent as never, async () => undefined);
    const { tabs, controller } = await watch();
    expect(controller).toBe('agent');
    expect(tabs).toEqual([
      { id: 2, title: 'Tab 2', url: 'https://example.com/2', picture: 'streaming', agent: 'codex', lastUsedAt: 1_789_000_000_000 },
      expect.objectContaining({ id: 3 }),
    ]);
  });

  it('streams nothing until somebody watches, and stops when they leave', async () => {
    const { watch, use, sent } = setUp();
    await use(1, 2);
    await settle();
    expect(sent('Page.startScreencast')).toEqual([]);
    await watch({ focusTabId: 2 });
    await settle();
    expect(sent('Page.startScreencast').map(({ tabId, params }) => [tabId, params.maxWidth])).toEqual([[1, 480], [2, 1280]]);
    expect(sent('Emulation.setFocusEmulationEnabled').map(({ params }) => params.enabled)).toEqual([true, true]);
    await vi.advanceTimersByTimeAsync(VIEWER_LEASE_MS + 10);
    expect(sent('Page.stopScreencast').map(({ tabId }) => tabId)).toEqual([1, 2]);
    expect(sent('Emulation.setFocusEmulationEnabled').map(({ params }) => params.enabled)).toEqual([true, true, false, false]);
  });

  it('answers a waiting viewer with each new picture once', async () => {
    const { watch, use, paint, sent } = setUp();
    await use(1);
    const first = await watch();
    await settle();
    const waiting = watch({ after: first.cursor, waitMs: 5_000 });
    await settle();
    paint(1, 'one');
    const second = await waiting;
    expect(second.frames).toEqual([{ tabId: 1, data: 'one', width: 1000, height: 500 }]);
    const nothing = watch({ after: second.cursor, waitMs: 1_000 });
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await nothing).frames).toEqual([]);
    expect(sent('Page.screencastFrameAck')).toEqual([{ tabId: 1, method: 'Page.screencastFrameAck', params: { sessionId: 7 } }]);
  });

  it('spreads pictures that are too large together over several answers', async () => {
    const { watch, use, paint } = setUp();
    await use(1, 2);
    const { cursor } = await watch();
    await settle();
    const large = 'x'.repeat(MAX_LIVE_FRAME_CHARACTERS - 10);
    paint(1, large);
    paint(2, large);
    const first = await watch({ after: cursor });
    expect(first.frames.map(({ tabId }) => tabId)).toEqual([1]);
    expect((await watch({ after: first.cursor })).frames.map(({ tabId }) => tabId)).toEqual([2]);
  });

  it('asks for a smaller picture when one is too large for the app', async () => {
    const { watch, use, paint, sent } = setUp();
    await use(1);
    await watch({ focusTabId: 1 });
    await settle();
    paint(1, 'x'.repeat(MAX_LIVE_FRAME_CHARACTERS + 1));
    await settle();
    expect(sent('Page.startScreencast').map(({ params }) => params.quality)).toEqual([60, 35]);
    expect((await watch({ focusTabId: 1 })).frames).toEqual([]);
  });

  it('takes a still picture of a page that does not repaint', async () => {
    const { watch, use, sent } = setUp();
    await use(1);
    await watch();
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await watch()).frames).toEqual([{ tabId: 1, data: 'still', width: 1000, height: 500 }]);
    expect(sent('Page.captureScreenshot')[0]!.params.clip).toEqual({ x: 0, y: 0, width: 1000, height: 500, scale: 0.48 });
  });

  it('keeps the six tabs used last and forgets closed ones', async () => {
    const { live, watch, use, stored } = setUp(Object.fromEntries(Array.from({ length: 8 }, (_, index) => [index + 1, {}])));
    for (let id = 1; id <= 7; id++) {
      vi.setSystemTime(Date.now() + 1);
      await use(id);
    }
    live.tabClosed(3);
    expect((await watch()).tabs.map(({ id }) => id)).toEqual([2, 4, 5, 6, 7]);
    expect((stored[LIVE_TABS_STORAGE_KEY] as { id: number }[]).map(({ id }) => id)).toEqual([2, 4, 5, 6, 7]);
  });

  it('shows the tabs asked for, and says when one does not exist', async () => {
    const { watch } = setUp();
    expect((await watch({ tabIds: [3] })).tabs.map(({ id }) => id)).toEqual([3]);
    await expect(watch({ tabIds: [99] })).rejects.toThrow('No tab with id: 99.');
  });

  it('never shows the pages of the extension itself', async () => {
    const { watch, use, commands } = setUp({ 1: { url: `${ORIGIN}src/audit/index.html` } });
    await use(1);
    expect((await watch()).tabs[0]!.picture).toBe('unavailable');
    await settle();
    expect(commands).toEqual([]);
  });

  it('says when Chrome refuses a picture, and tries again after the address changes', async () => {
    const { live, watch, use, answers } = setUp();
    answers['Page.enable'] = () => {
      throw new Error('Cannot access a chrome:// URL');
    };
    await use(1);
    await watch();
    await settle();
    expect((await watch()).tabs[0]!.picture).toBe('unavailable');
    delete answers['Page.enable'];
    live.tabChanged(1, { url: 'https://example.com/' });
    await settle();
    expect((await watch()).tabs[0]!.picture).toBe('streaming');
  });

  it('stays stopped after the user cancels debugging, until they ask for the picture again', async () => {
    const { live, watch, use, sent } = setUp();
    await use(1);
    await watch();
    await settle();
    live.sessionEnded(1, 'canceled_by_user');
    await settle();
    expect((await watch()).tabs[0]!.picture).toBe('stopped');
    expect(sent('Page.startScreencast')).toHaveLength(1);
    await watch({ restartTabId: 1 });
    await settle();
    expect(sent('Page.startScreencast')).toHaveLength(2);
  });

  it('starts again when an agent ends the debugging session', async () => {
    const { live, watch, use, sent } = setUp();
    await use(1);
    await watch();
    await settle();
    live.sessionEnded(1);
    await settle();
    expect(sent('Page.startScreencast')).toHaveLength(2);
  });
});

describe('operating a tab', () => {
  const click = { tabId: 1, events: [{ type: 'mouse_down', x: 1, y: 2 }, { type: 'mouse_up', x: 1, y: 2 }] };

  it('needs control first', async () => {
    const { live, sent } = setUp();
    await expect(live.dispatch('live.input', click)).rejects.toThrow('Take control before clicking or typing');
    expect(await live.dispatch('live.control', { controller: 'user' })).toEqual({ controller: 'user' });
    expect(await live.dispatch('live.input', click)).toEqual({ delivered: 2 });
    expect(sent('Input.dispatchMouseEvent').map(({ params }) => params.type)).toEqual(['mousePressed', 'mouseReleased']);
  });

  it('does not touch the pages of the extension itself', async () => {
    const { live, takeOver, commands } = setUp({ 1: { url: `${ORIGIN}src/audit/index.html` } });
    await takeOver.set('user');
    await expect(live.dispatch('live.input', click)).rejects.toThrow('cannot be operated');
    expect(commands).toEqual([]);
  });

  it('gives up on a page that is stuck on a dialog', async () => {
    const { live, takeOver, answers } = setUp();
    answers['Input.dispatchMouseEvent'] = () => new Promise(() => {});
    await takeOver.set('user');
    const stuck = expect(live.dispatch('live.input', click)).rejects.toThrow('showing a dialog');
    await vi.advanceTimersByTimeAsync(10_000);
    await stuck;
  });

  it('refuses malformed calls', () => {
    const { live } = setUp();
    expect(() => live.dispatch('live.control', { controller: 'nobody' })).toThrow('Invalid params for live.control');
  });
});
