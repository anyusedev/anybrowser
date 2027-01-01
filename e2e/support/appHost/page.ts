import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

declare const window: {
  mcpCallTool(params: { name: string; arguments?: Record<string, unknown> }): Promise<CallToolResult>;
  showApp(html: string, result: CallToolResult, theme: 'light' | 'dark'): Promise<void>;
};
declare const document: { querySelector(selector: string): any };

window.showApp = async (html, result, theme) => {
  const frame = document.querySelector('iframe');
  const availableDisplayModes: ('inline' | 'fullscreen')[] = ['inline', 'fullscreen'];
  const bridge = new AppBridge(null, { name: 'test host', version: '1.0.0' }, { serverTools: {} }, { hostContext: { theme, displayMode: 'inline', availableDisplayModes } });
  bridge.oncalltool = (params) => window.mcpCallTool(params);
  bridge.onsizechange = ({ height }) => {
    if (height !== undefined) frame.style.height = `${height}px`;
  };
  bridge.onrequestdisplaymode = async ({ mode }) => {
    document.querySelector('main').dataset.mode = mode;
    bridge.setHostContext({ theme, displayMode: mode, availableDisplayModes });
    return { mode };
  };
  const ready = new Promise<void>((resolve) => (bridge.oninitialized = () => resolve()));
  await bridge.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow));
  frame.srcdoc = html;
  await ready;
  await bridge.sendToolInput({ arguments: {} });
  await bridge.sendToolResult(result);
};
