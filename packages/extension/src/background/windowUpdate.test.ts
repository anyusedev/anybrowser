import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { updateWindow } from './windowUpdate.ts';

const tabs = [{ id: 1 }, { id: 2 }];
let state: string;
const update = vi.fn();
const get = vi.fn(async (id: number, { populate }: { populate: boolean }) => ({ id, state, ...(populate && { tabs }) }));

beforeEach(() => {
  vi.useFakeTimers();
  state = 'minimized';
  update.mockReset().mockImplementation(async (id: number) => ({ id, state: 'minimized' }));
  get.mockClear();
  vi.stubGlobal('chrome', { windows: { update, get } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('updateWindow', () => {
  it('returns the window with its tabs and passes on only the given changes', async () => {
    expect(await updateWindow({ windowId: 7, width: 900, height: undefined })).toEqual({ id: 7, state: 'minimized', tabs });
    expect(update).toHaveBeenCalledWith(7, { width: 900 });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('waits for the state to change when the browser still reports the old one', async () => {
    setTimeout(() => (state = 'normal'), 300);
    const updated = updateWindow({ windowId: 7, state: 'normal' });
    await vi.advanceTimersByTimeAsync(400);
    expect(await updated).toMatchObject({ state: 'normal' });
  });

  it('returns the real state when the window never reaches the requested one', async () => {
    const updated = updateWindow({ windowId: 7, state: 'fullscreen' });
    await vi.advanceTimersByTimeAsync(1_100);
    expect(await updated).toMatchObject({ state: 'minimized' });
  });
});
