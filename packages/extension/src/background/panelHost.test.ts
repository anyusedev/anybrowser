import { describe, expect, it, vi } from 'vitest';
import { panelHost } from './panelHost.ts';

describe('panelHost', () => {
  it("uses Chrome's side panel, which Chrome opens from the toolbar itself once asked to", async () => {
    const sidePanel = { setPanelBehavior: vi.fn(async () => undefined), open: vi.fn(async () => undefined) };
    const host = panelHost({ sidePanel })!;
    expect(sidePanel.setPanelBehavior).toHaveBeenCalledWith({ openPanelOnActionClick: true });
    await host.openFromToolbar(3);
    await host.open(4);
    expect(sidePanel.open.mock.calls).toEqual([[{ windowId: 3 }], [{ windowId: 4 }]]);
  });

  it("uses Firefox's sidebar, and closes it again from the toolbar as Chrome does", async () => {
    const sidebarAction = { open: vi.fn(async () => undefined), toggle: vi.fn(async () => undefined) };
    const host = panelHost({ sidebarAction })!;
    await host.openFromToolbar(3);
    expect(sidebarAction.toggle).toHaveBeenCalledTimes(1);
    expect(sidebarAction.open).not.toHaveBeenCalled();
    await host.open(3);
    expect(sidebarAction.open).toHaveBeenCalledTimes(1);
  });

  it('finds nowhere to show a panel in Safari', () => {
    expect(panelHost({})).toBeUndefined();
  });
});
