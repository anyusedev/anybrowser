import { describe, expect, it, vi } from 'vitest';
import { ASK_WINDOW_PAGE, ASK_WINDOW_PORT, AskWindows, type AskWindowApis } from './askWindow.ts';
import type { PopoverContent } from './popover.ts';

const PAGE = `chrome-extension://id/${ASK_WINDOW_PAGE}`;
const content: PopoverContent = {
  askId: 'ask-1',
  heading: 'claude-code asks',
  title: 'Submit?',
  message: 'This sends the form.',
  confirmLabel: 'Confirm',
  cancelLabel: 'Cancel',
  confirmedText: 'Confirmed.',
  cancelledText: 'Cancelled.',
  dragHint: 'Drag to move',
  dir: 'ltr',
  themeCss: '',
};

function event<Listener extends (...args: never[]) => unknown>() {
  const listeners: Listener[] = [];
  return { addListener: (listener: Listener) => void listeners.push(listener), fire: (...args: Parameters<Listener>) => listeners.forEach((listener) => listener(...args)) };
}

const settled = () => new Promise((done) => setTimeout(done, 0));

function setup() {
  const onConnect = event<(port: chrome.runtime.Port) => void>();
  const onUpdated = event<(tabId: number, info: { url?: string; status?: string }) => void>();
  const onRemoved = event<(tabId: number) => void>();
  let nextWindow = 100;
  const windows = {
    get: vi.fn(async () => ({ id: 1, left: 50, top: 10, width: 1_200 })),
    create: vi.fn(async (_options: chrome.windows.CreateData): Promise<unknown> => {
      const id = nextWindow++;
      return { id, tabs: [{ id: id + 1_000 }] };
    }),
    remove: vi.fn(async () => undefined),
    update: vi.fn(async () => undefined),
  };
  const tabs = { get: vi.fn(async (id: number) => ({ id, windowId: 1, url: 'https://shop.example/checkout#pay' })), onUpdated, onRemoved };
  const runtime = { getURL: (path: string) => `chrome-extension://id/${path}`, onConnect };
  const asks = new AskWindows({ tabs, windows, runtime } as unknown as AskWindowApis);

  const connect = (tabId: number, sender: object = {}, name = ASK_WINDOW_PORT) => {
    const onMessage = event<(message: unknown) => void>();
    const onDisconnect = event<() => void>();
    const port = { name, sender: { tab: { id: tabId }, url: PAGE, frameId: 0, ...sender }, onMessage, onDisconnect, postMessage: vi.fn(), disconnect: vi.fn() };
    onConnect.fire(port as unknown as chrome.runtime.Port);
    return port;
  };
  return { asks, windows, onUpdated, onRemoved, connect };
}

describe('AskWindows', () => {
  it('opens a window at the top of the one with the tab, and shows the question and its site there', async () => {
    const { asks, windows, connect } = setup();
    await asks.show(7, content);

    expect(windows.create).toHaveBeenCalledWith({ url: PAGE, type: 'popup', focused: true, width: 400, height: 240, left: 826, top: 106 });
    const port = connect(1_100);
    await settled();
    expect(port.postMessage).toHaveBeenCalledWith({
      heading: 'claude-code asks',
      title: 'Submit?',
      message: 'This sends the form.',
      confirmLabel: 'Confirm',
      cancelLabel: 'Cancel',
      confirmedText: 'Confirmed.',
      cancelledText: 'Cancelled.',
      dir: 'ltr',
      site: 'shop.example',
    });
  });

  it('opens on the left for a right-to-left language, and where the browser likes when the place is refused', async () => {
    const { asks, windows } = setup();
    windows.create.mockRejectedValueOnce(new Error('Invalid value for bounds.'));
    await asks.show(7, { ...content, dir: 'rtl' });

    expect(windows.create).toHaveBeenNthCalledWith(1, expect.objectContaining({ left: 74 }));
    expect(windows.create).toHaveBeenNthCalledWith(2, { url: PAGE, type: 'popup', focused: true, width: 400, height: 240 });
  });

  it('fails when no window opens', async () => {
    const { asks, windows } = setup();
    windows.create.mockResolvedValue(undefined);
    await expect(asks.show(7, content)).rejects.toThrow(/did not open a window/);
    expect(await asks.read(7, 'ask-1')).toBe('gone');
  });

  it('takes the first answer from its window only', async () => {
    const { asks, connect } = setup();
    await asks.show(7, content);
    const port = connect(1_100);
    await settled();

    port.onMessage.fire('anything');
    expect(await asks.read(7, 'ask-1')).toBe('pending');
    port.onMessage.fire('confirmed');
    port.onMessage.fire('cancelled');
    port.onDisconnect.fire();
    expect(await asks.read(7, 'ask-1')).toBe('confirmed');
  });

  it('turns away every other page that connects', async () => {
    const { asks, connect } = setup();
    await asks.show(7, content);

    const strangers = [connect(55), connect(1_100, { url: 'chrome-extension://id/src/welcome/index.html' }), connect(1_100, { frameId: 3 })];
    await settled();
    for (const port of strangers) {
      expect(port.disconnect).toHaveBeenCalled();
      port.onMessage.fire('confirmed');
    }
    expect(await asks.read(7, 'ask-1')).toBe('pending');

    connect(1_100);
    await settled();
    const again = connect(1_100);
    await settled();
    expect(again.disconnect).toHaveBeenCalled();
    expect(connect(1_100, {}, 'chat-panel').disconnect).not.toHaveBeenCalled();
  });

  it('takes a window that closes or leaves the question as a no', async () => {
    const { asks, connect, onRemoved, windows } = setup();
    await asks.show(7, content);
    onRemoved.fire(1_100);
    expect(await asks.read(7, 'ask-1')).toBe('cancelled');

    await asks.show(7, { ...content, askId: 'ask-2' });
    const port = connect(1_101);
    await settled();
    port.onDisconnect.fire();
    await settled();
    expect(await asks.read(7, 'ask-2')).toBe('cancelled');
    expect(windows.remove).toHaveBeenCalledWith(101);
  });

  it('drops the question when its tab goes to another address, but not within the page', async () => {
    const { asks, onUpdated, windows } = setup();
    await asks.show(7, content);

    onUpdated.fire(7, { status: 'loading' });
    onUpdated.fire(8, { url: 'https://other.example/' });
    onUpdated.fire(7, { url: 'https://shop.example/checkout#address' });
    expect(await asks.read(7, 'ask-1')).toBe('pending');

    onUpdated.fire(7, { url: 'https://other.example/' });
    await settled();
    expect(await asks.read(7, 'ask-1')).toBe('gone');
    expect(windows.remove).toHaveBeenCalledWith(100);
  });

  it('removes the window when the agent stops asking', async () => {
    const { asks, windows } = setup();
    await asks.show(7, content);
    expect(await asks.remove(7, 'ask-1')).toBe(true);
    await settled();
    expect(windows.remove).toHaveBeenCalledWith(100);
    expect(await asks.remove(7, 'ask-1')).toBe(false);
  });

  it('brings the window back to the front', async () => {
    const { asks, windows } = setup();
    await asks.show(7, content);
    await asks.reveal('ask-1');
    await asks.reveal('unknown');
    expect(windows.update.mock.calls).toEqual([[100, { focused: true }]]);
  });

  it('refuses tools that name the window or its tab until the window is gone', async () => {
    const { asks, onRemoved } = setup();
    await asks.show(7, content);

    for (const params of [{ tabId: 1_100 }, { tabIds: [7, 1_100] }, { windowId: 100 }]) expect(() => asks.refuse(params)).toThrow(/Agents cannot operate it/);
    for (const params of [undefined, {}, { tabId: 7 }, { tabIds: [7] }, { windowId: 1 }]) expect(() => asks.refuse(params)).not.toThrow();
    expect(asks.tabAskedAbout(1_100)).toBe(7);

    onRemoved.fire(1_100);
    expect(() => asks.refuse({ tabId: 1_100 })).not.toThrow();
    expect(asks.tabAskedAbout(1_100)).toBeUndefined();
  });
});
