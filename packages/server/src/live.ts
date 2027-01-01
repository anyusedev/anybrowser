import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ClientCapabilities } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  instanceParam,
  LIVE_CONTROL_METHOD,
  LIVE_CONTROL_TOOL,
  LIVE_INPUT_METHOD,
  LIVE_INPUT_TOOL,
  LIVE_POLL_TOOL,
  LIVE_VIEW_URI,
  LIVE_WATCH_METHOD,
  liveControlParams,
  liveInputParams,
  liveUpdate,
  liveWatchParams,
  MAX_LIVE_TABS,
  strictInput,
  WATCH_TOOL,
  type HelloMessage,
} from '@anybrowser/protocol';
import type { ExtensionBridge } from './bridge.ts';
import { LIVE_VIEW_HTML } from './gen/liveView.ts';
import type { InstanceSelector } from './instances.ts';
import { titled } from './titled.ts';

const UI_EXTENSION = 'io.modelcontextprotocol/ui';
const VIEW_MIME_TYPE = 'text/html;profile=mcp-app';
const BROWSER = 'chrome';
export const UI_CAPABILITIES = { extensions: { [UI_EXTENSION]: { mimeTypes: [VIEW_MIME_TYPE] } } };

const description =
  `Show the user a live view of the Chrome tabs that agents are using, here in this app. They can watch several tabs at once, open one large, and take over to click and type in it themselves. Call it when the user wants to see or follow what you do in the browser, or when they have to do a step themselves, such as signing in or solving a captcha, without leaving this app. ` +
  `Tabs appear as you use them; pass tabIds to show some right away. The view keeps updating by itself, so call this once and carry on working. While the user has control, your browser tools wait and then report that agents are paused.`;

const NOTE = 'The user sees the live view in this app now. Carry on; it updates by itself.';

const watchInput = {
  tabIds: z.array(z.number().int().nonnegative()).max(MAX_LIVE_TABS).optional().describe('Tabs to show right away, as ids from chrome_tabs_list. Other tabs appear when an agent uses them.'),
  instance: instanceParam,
};
const viewInstance = { instance: z.string().optional() };

const text = (value: string) => ({ type: 'text' as const, text: value });
const failure = (err: unknown) => ({ content: [text(err instanceof Error ? err.message : String(err))], isError: true });
const viewMeta = (visibility: ('model' | 'app')[]) => ({ ui: { resourceUri: LIVE_VIEW_URI, visibility }, 'ui/resourceUri': LIVE_VIEW_URI });
const resourceMeta = { ui: { prefersBorder: false, availableDisplayModes: ['inline', 'fullscreen'], preferredDisplayMode: 'fullscreen' } };

export function canShowViews(capabilities: ClientCapabilities | undefined): boolean {
  const extension = capabilities?.extensions?.[UI_EXTENSION] as { mimeTypes?: unknown } | undefined;
  if (!extension) return false;
  return !Array.isArray(extension.mimeTypes) || extension.mimeTypes.includes(VIEW_MIME_TYPE);
}

export function registerLiveView(server: McpServer, bridge: ExtensionBridge, selector: InstanceSelector, answeredBy: (hello: HelloMessage) => { type: 'text'; text: string }) {
  const page = server.registerResource('Live view', LIVE_VIEW_URI, { description: 'The live view of the tabs that agents use.', mimeType: VIEW_MIME_TYPE, _meta: resourceMeta }, async () => ({
    contents: [{ uri: LIVE_VIEW_URI, mimeType: VIEW_MIME_TYPE, text: LIVE_VIEW_HTML, _meta: resourceMeta }],
  }));

  const watch = server.registerTool(
    WATCH_TOOL,
    {
      description,
      inputSchema: strictInput(watchInput),
      ...titled('Show a live view of the browser', { readOnlyHint: true, openWorldHint: false }),
      _meta: viewMeta(['model', 'app']),
    },
    async ({ instance, tabIds }: { instance?: string; tabIds?: number[] }) => {
      try {
        await bridge.ready(BROWSER);
        const selected = selector.select(BROWSER, instance);
        const params = { viewer: randomUUID(), waitMs: 0, ...(tabIds && { tabIds }) };
        const { controller, tabs } = liveUpdate.parse(await bridge.request(BROWSER, LIVE_WATCH_METHOD, params, undefined, selected.instance));
        const shown = { ...(selected.instance !== undefined && { instance: selected.instance }), controller, tabs: tabs.map(({ id, title, url }) => ({ id, title, url })), note: NOTE };
        return { content: [...(selected.answeredBy ? [answeredBy(selected.answeredBy)] : []), text(JSON.stringify(shown, null, 2))] };
      } catch (err) {
        return failure(err);
      }
    },
  );

  const viewTool = (name: string, title: string, method: string, params: z.ZodObject, readOnlyHint: boolean) =>
    server.registerTool(
      name,
      {
        description: `${title}. Only the live view calls this.`,
        inputSchema: strictInput({ ...params.shape, ...viewInstance }),
        ...titled(title, { readOnlyHint, destructiveHint: false, openWorldHint: !readOnlyHint }),
        _meta: viewMeta(['app']),
      },
      async ({ instance, ...given }: { instance?: string }) => {
        try {
          return { content: [text(JSON.stringify(await bridge.request(BROWSER, method, given, undefined, instance)))] };
        } catch (err) {
          return failure(err);
        }
      },
    );

  const offered = [
    page,
    watch,
    viewTool(LIVE_POLL_TOOL, 'Get new pictures for the live view', LIVE_WATCH_METHOD, liveWatchParams, true),
    viewTool(LIVE_CONTROL_TOOL, 'Take over or hand back the browser', LIVE_CONTROL_METHOD, liveControlParams, false),
    viewTool(LIVE_INPUT_TOOL, 'Click and type in the live view', LIVE_INPUT_METHOD, liveInputParams, false),
  ];
  const offer = (enabled: boolean) => {
    for (const item of offered) item.enabled = enabled;
  };
  offer(false);
  server.server.oninitialized = () => offer(canShowViews(server.server.getClientCapabilities()));
}
