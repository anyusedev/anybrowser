import { fromBinary, toBinary, type DescMethod, type DescService, type Message } from '@bufbuild/protobuf';
import { AskService } from './gen/agent_browser_bridge/browser/v1/ask_pb.js';
import { BookmarksService } from './gen/agent_browser_bridge/browser/v1/bookmarks_pb.js';
import { ChatService } from './gen/agent_browser_bridge/browser/v1/chat_pb.js';
import { DownloadsService } from './gen/agent_browser_bridge/browser/v1/downloads_pb.js';
import { HistoryService } from './gen/agent_browser_bridge/browser/v1/history_pb.js';
import { InstanceService } from './gen/agent_browser_bridge/browser/v1/instance_pb.js';
import { NotificationsService } from './gen/agent_browser_bridge/browser/v1/notifications_pb.js';
import { PageService } from './gen/agent_browser_bridge/browser/v1/page_pb.js';
import { SearchService } from './gen/agent_browser_bridge/browser/v1/search_pb.js';
import { SessionsService } from './gen/agent_browser_bridge/browser/v1/sessions_pb.js';
import { TabsService } from './gen/agent_browser_bridge/browser/v1/tabs_pb.js';
import { TopSitesService } from './gen/agent_browser_bridge/browser/v1/top_sites_pb.js';
import { WindowsService } from './gen/agent_browser_bridge/browser/v1/windows_pb.js';
import { DebuggerService } from './gen/agent_browser_bridge/chrome/v1/debugger_pb.js';
import { PlanService } from './gen/agent_browser_bridge/chrome/v1/plan_pb.js';
import { ReadingListService } from './gen/agent_browser_bridge/chrome/v1/reading_list_pb.js';
import { SessionsService as ChromeSessionsService } from './gen/agent_browser_bridge/chrome/v1/sessions_pb.js';
import { TabGroupsService } from './gen/agent_browser_bridge/chrome/v1/tab_groups_pb.js';
import { TabsService as ChromeTabsService } from './gen/agent_browser_bridge/chrome/v1/tabs_pb.js';
import { ASK_CANCEL_METHOD, ASK_SHOW_METHOD, ASK_WAIT_METHOD, askBrowsers } from './ask.ts';
import { CHAT_PEEK_METHOD, CHAT_RECEIVE_METHOD, CHAT_SEND_METHOD, chatBrowsers } from './chat.ts';
import { messageFromJson, messageToJson } from './mapping.ts';
import { browserApis, SET_INSTANCE_NAME_METHOD, type Browser } from './tools.ts';

export const apiServicesNewestFirst: readonly DescService[] = [
  WindowsService,
  TabsService,
  HistoryService,
  SessionsService,
  BookmarksService,
  DownloadsService,
  TopSitesService,
  SearchService,
  NotificationsService,
  PageService,
  ChatService,
  AskService,
  InstanceService,
  ChromeTabsService,
  TabGroupsService,
  PlanService,
  ChromeSessionsService,
  ReadingListService,
  DebuggerService,
];

const methodAliases: Record<string, string> = {
  'debugger.sendCommand': 'cdp.send',
  'debugger.detach': 'cdp.detach',
};

const bareResults: Record<string, string> = {
  'windows.list': 'windows',
  'windows.create': 'window',
  'windows.update': 'window',
  'tabs.list': 'tabs',
  'tabs.move': 'tabs',
  'tabs.update': 'tab',
  'tabs.duplicate': 'tab',
  'tabs.group': 'group',
  'tabGroups.list': 'groups',
  'tabGroups.update': 'group',
  'tabGroups.move': 'group',
  'history.search': 'items',
  'history.getVisits': 'visits',
  'sessions.getRecentlyClosed': 'sessions',
  'sessions.getDevices': 'devices',
  'sessions.restore': 'session',
  'readingList.query': 'entries',
  'readingList.updateEntry': 'entry',
  'bookmarks.search': 'nodes',
  'bookmarks.getRecent': 'nodes',
  'bookmarks.getChildren': 'nodes',
  'bookmarks.getSubTree': 'nodes',
  'bookmarks.create': 'node',
  'bookmarks.update': 'node',
  'bookmarks.move': 'node',
  'downloads.search': 'items',
  'topSites.get': 'sites',
  'page.snapshot': 'text',
  'cdp.send': 'result',
};

const inlinedResults: Record<string, string> = {
  'tabs.create': 'tab',
  'tabs.navigate': 'tab',
  'tabs.waitFor': 'tab',
};

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

const namespaceOf = (serviceName: string) => lowerFirst(serviceName.slice(serviceName.lastIndexOf('.') + 1).replace(/Service$/, ''));

export function methodOf(rpcName: string): string {
  const [service = '', rpc = ''] = rpcName.split('/');
  const method = `${namespaceOf(service)}.${lowerFirst(rpc)}`;
  return methodAliases[method] ?? method;
}

export const rpcNameOf = (rpc: DescMethod) => `${rpc.parent.typeName}/${rpc.name}`;

const rpcs = apiServicesNewestFirst.flatMap((service) => service.methods);
const rpcsByName = new Map(rpcs.map((rpc) => [rpcNameOf(rpc), rpc]));

export const apiRpcs: readonly DescMethod[] = rpcs;
export const findRpc = (rpcName: string) => rpcsByName.get(rpcName);
export const rpcForMethod = (method: string, services: ReadonlySet<string>) =>
  rpcs.find((rpc) => services.has(rpc.parent.typeName) && methodOf(rpcNameOf(rpc)) === method);

const methodsOf = (browser: Browser): ReadonlySet<string> =>
  new Set<string>([
    ...browserApis[browser],
    SET_INSTANCE_NAME_METHOD,
    ...((chatBrowsers as readonly string[]).includes(browser) ? [CHAT_SEND_METHOD, CHAT_RECEIVE_METHOD, CHAT_PEEK_METHOD] : []),
    ...((askBrowsers as readonly string[]).includes(browser) ? [ASK_SHOW_METHOD, ASK_WAIT_METHOD, ASK_CANCEL_METHOD] : []),
  ]);

export function servicesFor(browser: Browser): string[] {
  const methods = methodsOf(browser);
  const packages = ['browser', browser].map((name) => `agent_browser_bridge.${name}.`);
  return apiServicesNewestFirst
    .filter(({ typeName }) => packages.some((prefix) => typeName.startsWith(prefix)))
    .filter((service) => service.methods.some((rpc) => methods.has(methodOf(rpcNameOf(rpc)))))
    .map(({ typeName }) => typeName);
}

export const encodeParams = (rpc: DescMethod, params: unknown): Uint8Array => toBinary(rpc.input, messageFromJson(rpc.input, params));
export const decodeParams = (rpc: DescMethod, payload: Uint8Array): unknown =>
  messageToJson(rpc.input, fromBinary(rpc.input, payload), { omitEmptyLists: true });

export function resultToMessage(rpc: DescMethod, result: unknown): Message {
  const method = methodOf(rpcNameOf(rpc));
  const bare = bareResults[method];
  if (bare !== undefined) return messageFromJson(rpc.output, { [bare]: result });
  const inlined = inlinedResults[method];
  return messageFromJson(rpc.output, inlined === undefined ? result : { ...(result as object), [inlined]: result });
}

export function messageToResult(rpc: DescMethod, message: Message): unknown {
  const method = methodOf(rpcNameOf(rpc));
  const json = messageToJson(rpc.output, message);
  const bare = bareResults[method];
  if (bare !== undefined) return json[bare] ?? null;
  const inlined = inlinedResults[method];
  if (inlined === undefined) return json;
  const { [inlined]: inner, ...rest } = json;
  return { ...(inner as object), ...rest };
}

export const encodeResult = (rpc: DescMethod, result: unknown): Uint8Array => toBinary(rpc.output, resultToMessage(rpc, result));
export const decodeResult = (rpc: DescMethod, payload: Uint8Array): unknown => messageToResult(rpc, fromBinary(rpc.output, payload));
