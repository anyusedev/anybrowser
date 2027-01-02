type SidePanel = Pick<typeof chrome.sidePanel, 'setPanelBehavior' | 'open'>;

interface SidebarAction {
  open(): Promise<void>;
  toggle(): Promise<void>;
}

export interface PanelHost {
  open(windowId: number): Promise<void>;
  openFromToolbar(windowId: number): Promise<void>;
}

function chromeSidePanel(sidePanel: SidePanel): PanelHost {
  void sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
  const open = (windowId: number) => sidePanel.open({ windowId });
  return { open, openFromToolbar: open };
}

const firefoxSidebar = (sidebar: SidebarAction): PanelHost => ({
  open: () => sidebar.open(),
  openFromToolbar: () => sidebar.toggle(),
});

export function panelHost(extension: object): PanelHost | undefined {
  const { sidePanel, sidebarAction } = extension as { sidePanel?: SidePanel; sidebarAction?: SidebarAction };
  if (sidePanel) return chromeSidePanel(sidePanel);
  if (sidebarAction) return firefoxSidebar(sidebarAction);
  return undefined;
}
