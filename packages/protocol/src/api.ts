import { fromBinary, toBinary, type DescMethod, type DescService, type Message } from '@bufbuild/protobuf';
import { AskService } from './gen/anybrowser/browser/v1/ask_pb.ts';
import { ChatService } from './gen/anybrowser/browser/v1/chat_pb.ts';
import { InstanceService } from './gen/anybrowser/browser/v1/instance_pb.ts';
import { LiveService } from './gen/anybrowser/browser/v1/live_pb.ts';
import { PageService } from './gen/anybrowser/browser/v1/page_pb.ts';
import { PlanService } from './gen/anybrowser/browser/v1/plan_pb.ts';
import { SearchService } from './gen/anybrowser/browser/v1/search_pb.ts';
import { TabGroupsService } from './gen/anybrowser/browser/v1/tab_groups_pb.ts';
import { TabsService } from './gen/anybrowser/browser/v1/tabs_pb.ts';
import { WindowsService } from './gen/anybrowser/browser/v1/windows_pb.ts';
import { BookmarksService as ChromeBookmarksService } from './gen/anybrowser/chrome/v1/bookmarks_pb.ts';
import { DebuggerService } from './gen/anybrowser/chrome/v1/debugger_pb.ts';
import { DownloadsService as ChromeDownloadsService } from './gen/anybrowser/chrome/v1/downloads_pb.ts';
import { HistoryService as ChromeHistoryService } from './gen/anybrowser/chrome/v1/history_pb.ts';
import { NotificationsService as ChromeNotificationsService } from './gen/anybrowser/chrome/v1/notifications_pb.ts';
import { ReadingListService } from './gen/anybrowser/chrome/v1/reading_list_pb.ts';
import { SessionsService as ChromeSessionsService } from './gen/anybrowser/chrome/v1/sessions_pb.ts';
import { TopSitesService as ChromeTopSitesService } from './gen/anybrowser/chrome/v1/top_sites_pb.ts';
import { BookmarksService as FirefoxBookmarksService } from './gen/anybrowser/firefox/v1/bookmarks_pb.ts';
import { DownloadsService as FirefoxDownloadsService } from './gen/anybrowser/firefox/v1/downloads_pb.ts';
import { HistoryService as FirefoxHistoryService } from './gen/anybrowser/firefox/v1/history_pb.ts';
import { NotificationsService as FirefoxNotificationsService } from './gen/anybrowser/firefox/v1/notifications_pb.ts';
import { SessionsService as FirefoxSessionsService } from './gen/anybrowser/firefox/v1/sessions_pb.ts';
import { TopSitesService as FirefoxTopSitesService } from './gen/anybrowser/firefox/v1/top_sites_pb.ts';
import { ASK_CANCEL_METHOD, ASK_SHOW_METHOD, ASK_WAIT_METHOD, askBrowsers } from './ask.ts';
import { browserApis, type Browser } from './browsers.ts';
import { CHAT_PEEK_METHOD, CHAT_RECEIVE_METHOD, CHAT_SEND_METHOD, chatBrowsers } from './chat.ts';
import { isInRelease } from './lifecycle.ts';
import { liveBrowsers, liveMethods } from './live.ts';
import { isFullyKnown, messageFromJson, messageToJson, type ToJsonOptions } from './mapping.ts';
import { SET_INSTANCE_NAME_METHOD, toolDefinitions } from './tools.ts';

export const apiServicesNewestFirst: readonly DescService[] = [
  WindowsService,
  TabsService,
  TabGroupsService,
  PlanService,
  PageService,
  SearchService,
  ChatService,
  AskService,
  LiveService,
  InstanceService,
  ChromeHistoryService,
  ChromeSessionsService,
  ChromeBookmarksService,
  ChromeDownloadsService,
  ChromeTopSitesService,
  ChromeNotificationsService,
  ReadingListService,
  DebuggerService,
  FirefoxHistoryService,
  FirefoxSessionsService,
  FirefoxBookmarksService,
  FirefoxDownloadsService,
  FirefoxTopSitesService,
  FirefoxNotificationsService,
];

export const methodAliases: Record<string, string> = {
  'debugger.sendCommand': 'cdp.send',
  'debugger.detach': 'cdp.detach',
};

export const bareResults: Record<string, string> = {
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

export const inlinedResults: Record<string, string> = {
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

export const methodsOf = (browser: Browser): ReadonlySet<string> =>
  new Set<string>([
    ...browserApis[browser],
    SET_INSTANCE_NAME_METHOD,
    ...((chatBrowsers as readonly string[]).includes(browser) ? [CHAT_SEND_METHOD, CHAT_RECEIVE_METHOD, CHAT_PEEK_METHOD] : []),
    ...((askBrowsers as readonly string[]).includes(browser) ? [ASK_SHOW_METHOD, ASK_WAIT_METHOD, ASK_CANCEL_METHOD] : []),
    ...((liveBrowsers as readonly string[]).includes(browser) ? liveMethods : []),
  ]);

export const methodsOfServices = (services: readonly string[]): string[] =>
  rpcs.filter((rpc) => services.includes(rpc.parent.typeName)).map((rpc) => methodOf(rpcNameOf(rpc)));

const SHARED_PACKAGE = 'browser';
const packageOf = ({ typeName }: DescService) => typeName.split('.')[1];

export function servicesFor(browser: Browser): string[] {
  const methods = methodsOf(browser);
  return apiServicesNewestFirst
    .filter((service) => [SHARED_PACKAGE, browser].includes(packageOf(service)!))
    .filter((service) => service.methods.some((rpc) => methods.has(methodOf(rpcNameOf(rpc)))))
    .map(({ typeName }) => typeName);
}

export const encodeParams = (rpc: DescMethod, params: unknown): Uint8Array => toBinary(rpc.input, messageFromJson(rpc.input, params));

export function decodeParams(rpc: DescMethod, payload: Uint8Array): unknown {
  const message = fromBinary(rpc.input, payload);
  const isTool = methodOf(rpcNameOf(rpc)) in toolDefinitions;
  if (isTool && !isFullyKnown(rpc.input, message)) throw new Error(`Unknown argument for ${methodOf(rpcNameOf(rpc))}`);
  return messageToJson(rpc.input, message, { omitEmptyLists: true });
}

export function resultToMessage(rpc: DescMethod, result: unknown): Message {
  const method = methodOf(rpcNameOf(rpc));
  const bare = bareResults[method];
  if (bare !== undefined) return messageFromJson(rpc.output, { [bare]: result });
  const inlined = inlinedResults[method];
  return messageFromJson(rpc.output, inlined === undefined ? result : { ...(result as object), [inlined]: result });
}

export function messageToResult(rpc: DescMethod, message: Message, options?: ToJsonOptions): unknown {
  const method = methodOf(rpcNameOf(rpc));
  const json = messageToJson(rpc.output, message, options);
  const bare = bareResults[method];
  if (bare !== undefined) return json[bare] ?? null;
  const inlined = inlinedResults[method];
  if (inlined === undefined) return json;
  const { [inlined]: inner, ...rest } = json;
  return { ...(inner as object), ...rest };
}

export const encodeResult = (rpc: DescMethod, result: unknown): Uint8Array => toBinary(rpc.output, resultToMessage(rpc, result));
export const decodeResult = (rpc: DescMethod, payload: Uint8Array, extensionVersion = ''): unknown =>
  messageToResult(rpc, fromBinary(rpc.output, payload), { includes: (field) => isInRelease(field, extensionVersion) });
