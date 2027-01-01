import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolbarBadge } from './toolbarBadge.ts';

describe('ToolbarBadge', () => {
  const setBadgeText = vi.fn(async () => undefined);

  beforeEach(() => {
    setBadgeText.mockClear();
    vi.stubGlobal('chrome', { action: { setBadgeText, setBadgeBackgroundColor: vi.fn(async () => undefined) } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('marks a connection to anyuse', () => {
    const badge = new ToolbarBadge();
    badge.showRemote(true);
    expect(setBadgeText).toHaveBeenLastCalledWith({ text: '↗' });
    badge.showRemote(false);
    expect(setBadgeText).toHaveBeenLastCalledWith({ text: '' });
  });

  it('keeps the unread count when the connection to anyuse comes or goes', () => {
    const badge = new ToolbarBadge();
    badge.showUnread(2);
    badge.showRemote(true);
    expect(setBadgeText).toHaveBeenLastCalledWith({ text: '2' });
    badge.showUnread(0);
    expect(setBadgeText).toHaveBeenLastCalledWith({ text: '↗' });
  });

  it('shows at most 99 unread messages', () => {
    new ToolbarBadge().showUnread(120);
    expect(setBadgeText).toHaveBeenLastCalledWith({ text: '99' });
  });

  it('leaves the badge alone in a browser that never connects to anyuse', () => {
    new ToolbarBadge().showRemote(false);
    expect(setBadgeText).not.toHaveBeenCalled();
  });
});
