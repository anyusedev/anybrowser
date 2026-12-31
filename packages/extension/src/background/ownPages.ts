const LINGERING_SCRIPT_COMMANDS = new Set(['Page.addScriptToEvaluateOnNewDocument', 'Page.addScriptToEvaluateOnLoad']);

export interface OwnPagesDeps {
  origin: string;
  getTab(tabId: number): Promise<Pick<chrome.tabs.Tab, 'url' | 'pendingUrl'>>;
}

export async function refuseOwnPages(method: string, params: unknown, { origin, getTab }: OwnPagesDeps): Promise<void> {
  if (method === 'cdp.detach' || !/^(page|cdp)\./.test(method)) return;
  const { tabId, method: command } = (params ?? {}) as { tabId?: unknown; method?: unknown };
  if (typeof tabId !== 'number') return;
  if (method === 'cdp.send' && LINGERING_SCRIPT_COMMANDS.has(String(command))) {
    throw new Error(`${String(command)} is not available, because the script would also run in this extension's own pages. Use chrome_page_evaluate after the page loads.`);
  }
  const { url, pendingUrl } = await getTab(tabId);
  if (url?.startsWith(origin) || pendingUrl?.startsWith(origin)) {
    throw new Error("Agents cannot read or operate Agent Browser Bridge's own pages. Ask the user to do this themselves.");
  }
}
