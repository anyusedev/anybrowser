import { beforeEach, describe, expect, it, vi } from 'vitest';

type DetachListener = (source: { tabId?: number }, reason: string) => void;

async function loadDebugger(sendCommand: () => Promise<unknown>) {
  vi.resetModules();
  const listeners: DetachListener[] = [];
  const attach = vi.fn(async () => {});
  vi.stubGlobal('chrome', {
    debugger: { attach, detach: async () => {}, sendCommand, onDetach: { addListener: (listener: DetachListener) => listeners.push(listener) } },
    tabs: { onRemoved: { addListener: () => {} } },
  });
  const { listenForDetach, send } = await import('./debugger.ts');
  return { attach, listenForDetach, send, detached: (reason: string) => listeners.forEach((listener) => listener({ tabId: 1 }, reason)) };
}

const notAttached = () => new Error('Debugger is not attached to the tab with id: 1.');

beforeEach(() => vi.useFakeTimers());

describe('when Chrome ends a debugging session', () => {
  it('reports that the user pressed Cancel, and only that', async () => {
    const { listenForDetach, detached } = await loadDebugger(async () => ({}));
    const onCancelled = vi.fn();
    listenForDetach(onCancelled);
    detached('target_closed');
    expect(onCancelled).not.toHaveBeenCalled();
    detached('canceled_by_user');
    expect(onCancelled).toHaveBeenCalledTimes(1);
  });

  it('does not attach again for a command that the user interrupted', async () => {
    let detached: (reason: string) => void = () => {};
    const loaded = await loadDebugger(async () => {
      detached('canceled_by_user');
      throw notAttached();
    });
    detached = loaded.detached;
    loaded.listenForDetach();
    await expect(loaded.send(1, 'Runtime.evaluate')).rejects.toThrow('not attached');
    expect(loaded.attach).toHaveBeenCalledTimes(1);
  });

  it('attaches again when the session ended for another reason', async () => {
    const results = [() => Promise.reject(notAttached()), async () => ({ done: true })];
    const { attach, send } = await loadDebugger(() => results.shift()!());
    expect(await send(1, 'Runtime.evaluate')).toEqual({ done: true });
    expect(attach).toHaveBeenCalledTimes(2);
  });
});
