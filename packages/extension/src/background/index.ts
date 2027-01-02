import { DEFAULT_PORT, isAskMethod, isChatMethod, isLiveMethod, type AgentInfo } from '@anybrowser/protocol';
import { Analytics, ANALYTICS_ENABLED_KEY, isPageEvent, type Properties } from './analytics.ts';
import { sessionTitle } from '../settings/sessionList.ts';
import { AskManager, chromeAskNotifier, debuggerPrompt, scriptingPrompt, type PagePrompt } from './ask.ts';
import { t } from '../i18n/messages.ts';
import { deviceKeys } from './anyuse/keyStore.ts';
import { platformName } from './anyuse/pairing.ts';
import { RemoteAccess } from './anyuse/remoteAccess.ts';
import { isAnyuseAppAsking, type InstalledAnswer } from './anyuse/webApp.ts';
import { ANYUSE_CHANGED, ANYUSE_CONNECT, ANYUSE_DISCONNECT, ANYUSE_GET_STATUS, type AnyuseStatus } from './anyuse/status.ts';
import { AuditLog, AUDIT_CHANGED, AUDIT_RETENTION_KEY, retentionDays } from './audit.ts';
import { AuditStore } from './auditStore.ts';
import { BridgeClient, type ConnectionStatus } from './bridgeClient.ts';
import { ChatPanel } from './chatPanel.ts';
import { ToolbarBadge } from './toolbarBadge.ts';
import { restoreAfterReload, saveForReload } from './carryOver.ts';
import { browserLabel, detectBrowser, INSTANCE_NAME_KEY, instanceName } from './browser.ts';
import { isAttached, listenForDetach, onSessionEnded, send } from './debugger.ts';
import { LiveView } from './live.ts';
import { refuseOwnPages } from './ownPages.ts';
import { panelHost } from './panelHost.ts';
import { listenForPageToolEvents } from './pageTools.ts';
import { HAND_BACK_MESSAGE, TakeOver } from './takeOver.ts';
import { applyUpdatesWhenIdle } from './update.ts';
import { dispatch } from './handlers.ts';
import { browserTraits, keepAwake, notificationOptions, usageAnalyticsKey } from './traits.ts';
import { UsageTracker } from './usage.ts';

const WELCOME_PAGE = 'src/welcome/index.html';
const RECONNECT_ALARM = 'agent-browser-bridge-reconnect';
const AUDIT_PRUNE_ALARM = 'anybrowser-audit-prune';
const BRIDGE_PORT = Number(import.meta.env.VITE_BRIDGE_PORT || DEFAULT_PORT);
const ANYUSE_URL = import.meta.env.VITE_ANYUSE_URL;
const toolbarBadge = new ToolbarBadge();
const browser = detectBrowser(chrome.runtime.getURL(''));

const statusTitle = ({ state, agents }: ConnectionStatus) => {
  if (state !== 'connected') return t('actionTitleDisconnected');
  if (!agents.length) return t('actionTitleConnected');
  return t('actionTitleConnectedTo', agents.map(sessionTitle).join(', '));
};

const connectionTitle = (local: ConnectionStatus, remote: AnyuseStatus | undefined) => {
  const isRemote = remote?.state === 'connected';
  const showsLocal = local.state === 'connected' || !isRemote;
  return [...(showsLocal ? [statusTitle(local)] : []), ...(isRemote ? [t('anyuseConnected', remote.name ?? '')] : [])].join('\n');
};

const showStatus = async (local: ConnectionStatus, remote: AnyuseStatus | undefined) => {
  const isRemote = remote?.state === 'connected';
  const icon = local.state === 'connected' || isRemote ? 'connected' : 'disconnected';
  void chrome.action.setIcon({ path: { 16: `icons/${icon}-16.png`, 32: `icons/${icon}-32.png` } });
  toolbarBadge.showRemote(isRemote);
  const title = (await takeOver?.current()) === 'user' ? t('takeOverActive') : connectionTitle(local, remote);
  void chrome.action.setTitle({ title });
};

const analytics = new Analytics({
  apiKey: usageAnalyticsKey(browser, import.meta.env.VITE_POSTHOG_KEY),
  host: import.meta.env.VITE_POSTHOG_HOST ?? 'https://eu.i.posthog.com',
  version: chrome.runtime.getManifest().version,
  storage: chrome.storage.local,
  fetch: (...args) => fetch(...args),
});

const usage = new UsageTracker({
  analytics,
  storage: chrome.storage.local,
  countBrowser: async () => {
    const windows = await chrome.windows.getAll({ populate: true });
    return { windows: windows.length, tabs: windows.reduce((sum, w) => sum + (w.tabs?.length ?? 0), 0) };
  },
  installType: async () => (await chrome.management.getSelf()).installType,
});

const carriedOver = restoreAfterReload(chrome.storage.session, chrome.storage.local).catch(() => undefined);

const chatHost = panelHost(chrome);
const chatPanel = chatHost
  ? new ChatPanel({ host: chatHost, ready: carriedOver, badge: toolbarBadge, notificationOptions: (options) => notificationOptions(browser, options) })
  : undefined;

const takeOver = (chrome as Partial<typeof chrome>).debugger
  ? new TakeOver(chrome.storage.session, {
      ready: carriedOver,
      onChange: () => {
        liveView?.changed();
        void showStatus(client.status, remote?.status);
      },
    })
  : undefined;

const liveView = takeOver
  ? new LiveView({
      tabs: chrome.tabs,
      storage: chrome.storage.session,
      takeOver,
      send,
      isAttached,
      ownOrigin: chrome.runtime.getURL(''),
      ready: carriedOver,
    })
  : undefined;
if (liveView) {
  chrome.debugger.onEvent.addListener((source, method, params) => liveView.debuggerEvent(source, method, params));
  onSessionEnded((tabId, reason) => liveView.sessionEnded(tabId, reason));
  chrome.tabs.onUpdated.addListener((tabId, change) => liveView.tabChanged(tabId, change));
  chrome.tabs.onRemoved.addListener((tabId) => liveView.tabClosed(tabId));
}

const pagePrompt = (): PagePrompt | undefined => {
  const extension = chrome as Partial<typeof chrome>;
  if (extension.debugger) return debuggerPrompt(send);
  if (extension.scripting) return scriptingPrompt(extension.scripting);
  return undefined;
};

const notifications = (chrome as Partial<typeof chrome>).notifications;
const asks: AskManager = new AskManager({
  prompt: pagePrompt(),
  tabs: chrome.tabs,
  focusWindow: (windowId) => chrome.windows.update(windowId, { focused: true }),
  ...(notifications && {
    notifier: chromeAskNotifier(
      notifications,
      (askId) => void asks.reveal(askId),
      (options) => notificationOptions(browser, options),
    ),
  }),
});
chrome.tabs.onRemoved.addListener((tabId) => asks.tabClosed(tabId));

const runTool = async (method: string, params: unknown, agent: AgentInfo | null) => {
  if (isAskMethod(method)) return asks.dispatch(method, params, agent);
  const started = Date.now();
  try {
    asks.refuseWhileAsking(method, params);
    await refuseOwnPages(method, params, { origin: chrome.runtime.getURL(''), getTab: (tabId) => chrome.tabs.get(tabId) });
    const result = await dispatch(method, params, browser);
    void usage.toolCalled({ method, params, agent, result, durationMs: Date.now() - started });
    return result;
  } catch (error) {
    void usage.toolCalled({ method, params, agent, error, durationMs: Date.now() - started });
    throw error;
  }
};

const trackedDispatch = async (method: string, params: unknown, agent: AgentInfo | null) => {
  await carriedOver;
  if (isLiveMethod(method)) {
    if (!liveView) throw new Error('This browser has no live view.');
    return liveView.dispatch(method, params);
  }
  if (isChatMethod(method)) {
    if (!chatPanel) throw new Error('This browser has no chat panel yet. Continue in your own window.');
    return chatPanel.store.dispatch(method, params, agent);
  }
  const run = () => runTool(method, params, agent);
  if (!takeOver || !liveView) return run();
  return takeOver.run(method, () => liveView.whileUsing(method, params, agent, run));
};

const auditLog = new AuditLog({
  store: new AuditStore(),
  browser: {
    getTab: (tabId) => chrome.tabs.get(tabId),
    windowTabs: (windowId) => chrome.tabs.query({ windowId }),
    windows: () => chrome.windows.getAll(),
  },
  retentionDays: async () => retentionDays((await chrome.storage.local.get(AUDIT_RETENTION_KEY))[AUDIT_RETENTION_KEY]),
  onChange: () => void chrome.runtime.sendMessage({ type: AUDIT_CHANGED }).catch(() => undefined),
});
void auditLog.prune();

const recordedDispatch = (method: string, params: unknown, agent: AgentInfo | null) =>
  auditLog.record({ method, params, agent }, () => trackedDispatch(method, params, agent));

const client: BridgeClient = new BridgeClient(
  `ws://127.0.0.1:${BRIDGE_PORT}`,
  recordedDispatch,
  (status) => {
    usage.setConnected(status.state === 'connected');
    chatPanel?.agentsChanged(status.agents);
    if (status.state === 'connected') void usage.milestone('first_connected');
    void showStatus(status, remote?.status);
    chrome.runtime.sendMessage({ type: 'STATUS_CHANGED', status }).catch(() => {
      /* no welcome page open */
    });
  },
  { keepAwake: keepAwake(browser, chrome.runtime) },
);

const remote: RemoteAccess | undefined = ANYUSE_URL && browserTraits[browser].remoteAccess
  ? new RemoteAccess({
      url: ANYUSE_URL,
      version: chrome.runtime.getManifest().version,
      dispatch: recordedDispatch,
      keys: deviceKeys,
      local: chrome.storage.local,
      session: chrome.storage.session,
      fetch: (...args) => fetch(...args),
      describe: async () => ({
        name: (await instanceName(chrome.storage.local)) ?? browserLabel(chrome.runtime.getURL(''), navigator.userAgent, 'brave' in navigator),
        platform: platformName((await chrome.runtime.getPlatformInfo()).os),
      }),
      openPage: (url) => void chrome.tabs.create({ url }),
      onStatus: (status) => {
        void showStatus(client.status, status);
        chrome.runtime.sendMessage({ type: ANYUSE_CHANGED, status }).catch(() => undefined);
      },
      keepAwake: keepAwake(browser, chrome.runtime),
    })
  : undefined;

const syncUninstallSurvey = async () => {
  const survey = import.meta.env.VITE_UNINSTALL_SURVEY_URL;
  if (!survey) return;
  if (!(await analytics.isEnabled())) return chrome.runtime.setUninstallURL('');
  const url = new URL(survey);
  url.searchParams.set('distinct_id', await analytics.distinctId());
  await chrome.runtime.setUninstallURL(url.toString());
};
void syncUninstallSurvey();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (ANALYTICS_ENABLED_KEY in changes) void syncUninstallSurvey();
  if (INSTANCE_NAME_KEY in changes) client.reintroduce();
  if (AUDIT_RETENTION_KEY in changes) void auditLog.prune();
});

listenForDetach(() => {
  if (remote?.status.state !== 'pairing') void remote?.disconnect();
});
listenForPageToolEvents();

const everyConnection = {
  whenIdle: async () => void (await Promise.all([client.whenIdle(), remote?.whenIdle()])),
  announceReload: async () => void (await Promise.all([client.announceReload(), remote?.announceReload()])),
};

const openWelcome = () => chrome.tabs.create({ url: chrome.runtime.getURL(WELCOME_PAGE) });

applyUpdatesWhenIdle(chrome.runtime, everyConnection, {
  beforeReload: () => saveForReload(chrome.storage.session, chrome.storage.local),
});

chrome.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
  if (reason === 'install') {
    void openWelcome();
    void usage.installed();
  } else if (reason === 'update') {
    void analytics.capture('extension_updated', { previous_version: previousVersion ?? null });
  }
});

const openWelcomeFromToolbar = () => {
  void openWelcome();
  void analytics.capture('setup_page_opened');
};

chrome.action.onClicked.addListener(async (tab) => {
  if (await chatPanel?.openFromToolbar(tab.windowId)) return;
  openWelcomeFromToolbar();
});

// The service worker may be stopped while no agent is running; the alarm wakes it
// periodically so it notices when an MCP server appears.
chrome.alarms.create(RECONNECT_ALARM, { periodInMinutes: 0.5 });
chrome.alarms.create(AUDIT_PRUNE_ALARM, { periodInMinutes: 60 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AUDIT_PRUNE_ALARM) void auditLog.prune();
  if (alarm.name !== RECONNECT_ALARM) return;
  client.connect();
  void remote?.resume();
  void usage.dailyActive();
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (chatPanel?.handles(message)) {
    chatPanel.handle(message).then(
      () => respond({ ok: true }),
      (error: unknown) => respond({ ok: false, error: error instanceof Error ? error.message : String(error) }),
    );
    return true;
  }
  if (message?.type === HAND_BACK_MESSAGE) {
    void takeOver?.set('agent');
  } else if (message?.type === ANYUSE_GET_STATUS) {
    respond(remote?.status);
  } else if (message?.type === ANYUSE_CONNECT) {
    void remote?.connect();
  } else if (message?.type === ANYUSE_DISCONNECT) {
    void remote?.disconnect();
  } else if (message?.type === 'GET_STATUS') {
    respond(client.status);
  } else if (message?.type === 'RECONNECT') {
    client.connect();
    respond(client.status);
  } else if (message?.type === 'TRACK' && isPageEvent(message.event)) {
    void analytics.capture(message.event, (message.properties ?? {}) as Properties);
  }
  return false;
});

chrome.runtime.onMessageExternal?.addListener((message, sender, respond: (answer: InstalledAnswer) => void) => {
  if (!isAnyuseAppAsking(message, sender)) return;
  respond({ version: chrome.runtime.getManifest().version, canConnect: remote !== undefined });
});

client.connect();
void remote?.resume();
void usage.dailyActive();
