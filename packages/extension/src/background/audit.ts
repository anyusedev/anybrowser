import {
  ASK_SHOW_METHOD,
  ASK_WAIT_METHOD,
  CHAT_PEEK_METHOD,
  CHAT_RECEIVE_METHOD,
  LIVE_INPUT_METHOD,
  LIVE_WATCH_METHOD,
  type AgentInfo,
} from '@anybrowser/protocol';

export const AUDIT_RETENTION_KEY = 'auditRetentionDays';
export const AUDIT_RETENTION_CHOICES = [1, 7, 30, 90] as const;
export const DEFAULT_AUDIT_RETENTION_DAYS = 7;
export const AUDIT_CHANGED = 'AUDIT_CHANGED';
export const LOG_CLEARED_METHOD = 'log.cleared';

const DAY_MS = 24 * 60 * 60_000;
const MAX_PARAMS_LENGTH = 100_000;
const MAX_TEXT_LENGTH = 4_000;
const MAX_TABS = 50;

export type AuditOutcome = 'unfinished' | 'succeeded' | 'failed';

export interface AuditTab {
  id: number;
  title?: string;
  url?: string;
  private?: true;
}

export interface AuditEntry {
  id: string;
  at: number;
  method: string;
  agent: AgentInfo | null;
  outcome: AuditOutcome;
  tabs: AuditTab[];
  params?: unknown;
  private?: true;
  durationMs?: number;
  resultLength?: number;
  answer?: string;
  error?: string;
}

export interface ReceivedCall {
  method: string;
  params: unknown;
  agent: AgentInfo | null;
}

export interface AuditWriter {
  put(entry: AuditEntry): Promise<void>;
  deleteBefore(time: number): Promise<void>;
}

export interface AuditBrowser {
  getTab(tabId: number): Promise<chrome.tabs.Tab>;
  windowTabs(windowId: number): Promise<chrome.tabs.Tab[]>;
  windows(): Promise<chrome.windows.Window[]>;
}

export interface AuditLogDeps {
  store: AuditWriter;
  browser: AuditBrowser;
  retentionDays: () => Promise<number>;
  onChange?: () => void;
  now?: () => number;
  newId?: () => string;
}

type Fields = Record<string, unknown>;

const fieldsOf = (value: unknown): Fields => (value && typeof value === 'object' ? (value as Fields) : {});
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const isId = (value: unknown): value is number => typeof value === 'number';
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const shortened = (text: string, limit: number) =>
  text.length > limit ? `${text.slice(0, limit)}… [first ${limit} of ${text.length} characters]` : text;

const lengthOf = (value: unknown) => {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return 0;
  }
};

export const retentionDays = (stored: unknown): number =>
  AUDIT_RETENTION_CHOICES.find((days) => days === stored) ?? DEFAULT_AUDIT_RETENTION_DAYS;

const hiddenText = (text: unknown) => `[${typeof text === 'string' ? [...text].length : 0} characters not recorded]`;

const TYPING_COMMANDS = new Set(['Input.insertText', 'Input.imeSetComposition', 'Input.dispatchKeyEvent']);

export function withoutTypedText(method: string, params: unknown): unknown {
  const fields = fieldsOf(params);
  if (method === 'page.type' && 'text' in fields) return { ...fields, text: hiddenText(fields.text) };
  if (method === 'page.pressKey' && typeof fields.key === 'string' && [...fields.key].length === 1) return { ...fields, key: hiddenText(fields.key) };
  if (method === 'cdp.send' && TYPING_COMMANDS.has(String(fields.method))) return { ...fields, params: hiddenText(fieldsOf(fields.params).text) };
  if (method === LIVE_INPUT_METHOD) return { tabId: fields.tabId, events: listOf(fields.events).length };
  return params;
}

function recordedParams(method: string, params: unknown): unknown {
  const visible = withoutTypedText(method, params);
  const json = JSON.stringify(visible);
  return json !== undefined && json.length > MAX_PARAMS_LENGTH ? shortened(json, MAX_PARAMS_LENGTH) : visible;
}

export function tabIdsIn(params: unknown): number[] {
  const { tabId, tabIds, ungroupTabIds, groups } = fieldsOf(params);
  const grouped = listOf(groups).flatMap((group) => listOf(fieldsOf(group).tabIds));
  return [...new Set([tabId, ...listOf(tabIds), ...grouped, ...listOf(ungroupTabIds)].filter(isId))];
}

function describeTab(tab: chrome.tabs.Tab): AuditTab {
  const id = tab.id ?? -1;
  if (tab.incognito) return { id, private: true };
  return { id, title: shortened(tab.title ?? '', MAX_TEXT_LENGTH), url: shortened(tab.url || tab.pendingUrl || '', MAX_TEXT_LENGTH) };
}

const USES_FOCUSED_WINDOW = new Set(['tabs.create', 'search.query', ASK_SHOW_METHOD]);

async function targetsPrivateWindow({ method, params }: ReceivedCall, browser: AuditBrowser): Promise<boolean> {
  const { windowId, incognito } = fieldsOf(params);
  if (incognito === true) return true;
  if (!isId(windowId) && !USES_FOCUSED_WINDOW.has(method)) return false;
  const windows = await browser.windows();
  return windows.some((window) => window.incognito && (isId(windowId) ? window.id === windowId : window.focused));
}

async function targetsOf(call: ReceivedCall, browser: AuditBrowser): Promise<{ tabs: AuditTab[]; isPrivate: boolean }> {
  const { windowId } = fieldsOf(call.params);
  const tabs =
    call.method === 'windows.remove' && isId(windowId)
      ? (await browser.windowTabs(windowId)).slice(0, MAX_TABS).map(describeTab)
      : await Promise.all(
          tabIdsIn(call.params)
            .slice(0, MAX_TABS)
            .map((id) => browser.getTab(id).then(describeTab, (): AuditTab => ({ id }))),
        );
  return { tabs, isPrivate: tabs.length ? tabs.every((tab) => tab.private) : await targetsPrivateWindow(call, browser) };
}

function tabInResult(result: unknown): AuditTab[] {
  const tab = fieldsOf(fieldsOf(result).tab ?? result);
  if (!isId(tab.id) || typeof tab.url !== 'string') return [];
  return [{ id: tab.id, title: shortened(String(tab.title ?? ''), MAX_TEXT_LENGTH), url: shortened(tab.url, MAX_TEXT_LENGTH) }];
}

const POLLS: Record<string, (result: Fields) => boolean> = {
  [ASK_WAIT_METHOD]: ({ answer }) => answer !== 'pending',
  [CHAT_RECEIVE_METHOD]: ({ messages }) => listOf(messages).length > 0,
  [CHAT_PEEK_METHOD]: () => false,
  [LIVE_WATCH_METHOD]: () => false,
  [LIVE_INPUT_METHOD]: () => false,
};

export class AuditLog {
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(private readonly deps: AuditLogDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? (() => crypto.randomUUID());
  }

  async record<T>(call: ReceivedCall, run: () => Promise<T>): Promise<T> {
    const { method, params, agent } = call;
    const at = this.now();
    const { tabs, isPrivate } = await targetsOf(call, this.deps.browser).catch(() => ({ tabs: [], isPrivate: false }));
    const entry: AuditEntry = {
      id: this.newId(),
      at,
      method: shortened(method, MAX_TEXT_LENGTH),
      agent,
      outcome: 'unfinished',
      tabs,
      ...(isPrivate ? { private: true } : { params: recordedParams(method, params) }),
    };
    const hasNews = Object.hasOwn(POLLS, method) ? POLLS[method] : undefined;
    if (!hasNews) void this.write(entry);
    const started = this.now();
    try {
      const result = await run();
      if (!hasNews || hasNews(fieldsOf(result))) {
        const { answer } = fieldsOf(result);
        void this.write({
          ...entry,
          outcome: 'succeeded',
          durationMs: this.now() - started,
          resultLength: lengthOf(result),
          tabs: tabs.length || isPrivate ? tabs : tabInResult(result),
          ...(method === ASK_WAIT_METHOD && { answer: String(answer) }),
        });
      }
      return result;
    } catch (error) {
      void this.write({
        ...entry,
        outcome: 'failed',
        durationMs: this.now() - started,
        ...(!isPrivate && { error: shortened(messageOf(error), MAX_TEXT_LENGTH) }),
      });
      throw error;
    }
  }

  async prune(): Promise<void> {
    try {
      await this.deps.store.deleteBefore(this.now() - (await this.deps.retentionDays()) * DAY_MS);
      this.deps.onChange?.();
    } catch (error) {
      console.warn('Could not remove old activity log entries.', error);
    }
  }

  private async write(entry: AuditEntry) {
    try {
      await this.deps.store.put(entry);
      this.deps.onChange?.();
    } catch (error) {
      console.warn('Could not write to the activity log.', error);
    }
  }
}
