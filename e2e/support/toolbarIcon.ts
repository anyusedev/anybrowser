import type { BrowserContext, CDPSession } from 'playwright';

interface TabTarget {
  targetId: string;
  url: string;
}

interface TabTargetSession {
  send(method: 'Target.getTargets', params: { filter: Array<{ type: string }> }): Promise<{ targetInfos: TabTarget[] }>;
  send(method: 'Extensions.triggerAction', params: { id: string; targetId: string }): Promise<void>;
  detach: CDPSession['detach'];
}

export async function clickToolbarIcon(context: BrowserContext, extensionId: string, tabUrl: string): Promise<void> {
  const session = (await context.browser()!.newBrowserCDPSession()) as unknown as TabTargetSession;
  try {
    const { targetInfos } = await session.send('Target.getTargets', { filter: [{ type: 'tab' }] });
    const tab = targetInfos.find(({ url }) => url === tabUrl);
    if (!tab) throw new Error(`No tab shows ${tabUrl}.`);
    await session.send('Extensions.triggerAction', { id: extensionId, targetId: tab.targetId });
  } finally {
    await session.detach();
  }
}
