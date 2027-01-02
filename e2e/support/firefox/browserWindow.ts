import { FIREFOX_ADDON_ID } from '../../../packages/extension/src/firefoxManifest.ts';
import { connectRemoteDebugger } from './remoteDebugging.ts';

const WIDGET_ID = `${FIREFOX_ADDON_ID.replace(/[^a-z0-9_-]/g, '_')}-browser-action`;
const TOOLBAR_BUTTON = `window.document.getElementById('${WIDGET_ID}').querySelector('.unified-extensions-item-action-button')`;

async function evaluateInBrowserWindow<T>(port: number, expression: string): Promise<T> {
  const remote = await connectRemoteDebugger(port);
  try {
    const { processDescriptor } = await remote.request({ to: 'root', type: 'getProcess', id: 0 });
    const { process: target } = await remote.request({ to: (processDescriptor as { actor: string }).actor, type: 'getTarget' });
    const { consoleActor } = target as { consoleActor: string };
    const text = `(() => {
      const window = Services.wm.getMostRecentWindow('navigator:browser');
      return JSON.stringify(${expression}) ?? 'null';
    })()`;
    await remote.request({ to: consoleActor, type: 'evaluateJSAsync', text });
    let evaluated = await remote.next(consoleActor);
    while (evaluated.type !== 'evaluationResult') evaluated = await remote.next(consoleActor);
    if (evaluated.hasException) throw new Error(`Firefox's window threw: ${String(evaluated.exceptionMessage)}`);
    return JSON.parse(String(evaluated.result)) as T;
  } finally {
    remote.close();
  }
}

export interface FirefoxWindow {
  pinToolbarButton(): Promise<void>;
  clickToolbarButton(): Promise<void>;
  toolbarBadge(): Promise<string>;
  openSidebar(): Promise<string | null>;
}

export function firefoxWindow(port: number): FirefoxWindow {
  const evaluate = <T>(expression: string) => evaluateInBrowserWindow<T>(port, expression);
  return {
    async pinToolbarButton() {
      await evaluate(`window.CustomizableUI.addWidgetToArea('${WIDGET_ID}', 'nav-bar')`);
    },
    async clickToolbarButton() {
      await evaluate(`(() => {
        const { x, y, width, height } = ${TOOLBAR_BUTTON}.getBoundingClientRect();
        if (!width) throw new Error('The toolbar button is not visible.');
        for (const type of ['mousedown', 'mouseup']) window.synthesizeMouseEvent(type, x + width / 2, y + height / 2, { button: 0, clickCount: 1 }, {});
      })()`);
    },
    toolbarBadge: () => evaluate(`${TOOLBAR_BUTTON}.getAttribute('badge') ?? ''`),
    openSidebar: () => evaluate(`window.SidebarController.isOpen ? window.SidebarController.title : null`),
  };
}
