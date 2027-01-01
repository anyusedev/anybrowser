import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTROLLER_STORAGE_KEY, INTERRUPTED, JUST_RESUMED, PAUSED_CALL_WAIT_MS, STILL_PAUSED, TakeOver } from './takeOver.ts';

function storage(items: Record<string, unknown> = {}) {
  return { items, get: async (key: string) => (key in items ? { [key]: items[key] } : {}), set: async (next: Record<string, unknown>) => void Object.assign(items, next) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('taking over the browser', () => {
  it('lets agents work until the user takes control', async () => {
    expect(await new TakeOver(storage()).run('page.click', async () => 'clicked')).toBe('clicked');
  });

  it('holds a call back and then says that nothing was done', async () => {
    const takeOver = new TakeOver(storage());
    await takeOver.set('user');
    const work = vi.fn();
    const call = takeOver.run('page.click', work).catch((error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(PAUSED_CALL_WAIT_MS);
    expect(await call).toBe(STILL_PAUSED);
    expect(work).not.toHaveBeenCalled();
  });

  it('tells a waiting call to look again once the user hands back', async () => {
    const takeOver = new TakeOver(storage());
    await takeOver.set('user');
    const work = vi.fn();
    const call = takeOver.run('page.click', work).catch((error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(1_000);
    await takeOver.set('agent');
    expect(await call).toBe(JUST_RESUMED);
    expect(work).not.toHaveBeenCalled();
    expect(await takeOver.run('page.click', async () => 'clicked')).toBe('clicked');
  });

  it('cuts off a call that is running', async () => {
    const takeOver = new TakeOver(storage());
    const call = takeOver.run('page.waitFor', () => new Promise(() => {})).catch((error: Error) => error.message);
    await takeOver.set('user');
    expect(await call).toBe(INTERRUPTED);
  });

  it('lets agents wait for an answer, but not ask a new question', async () => {
    const takeOver = new TakeOver(storage(), { waitMs: 10 });
    await takeOver.set('user');
    expect(await takeOver.run('ask.wait', async () => 'pending')).toBe('pending');
    const asked = expect(takeOver.run('ask.show', async () => 'shown')).rejects.toThrow(STILL_PAUSED);
    await vi.advanceTimersByTimeAsync(10);
    await asked;
  });

  it('keeps control with the user when the extension restarts', async () => {
    const kept = storage();
    await new TakeOver(kept).set('user');
    expect(kept.items).toEqual({ [CONTROLLER_STORAGE_KEY]: 'user' });
    const onChange = vi.fn();
    expect(await new TakeOver(kept, { onChange }).current()).toBe('user');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('user');
  });
});
