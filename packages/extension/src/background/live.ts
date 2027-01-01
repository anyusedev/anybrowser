import {
  LIVE_CONTROL_METHOD,
  LIVE_INPUT_METHOD,
  LIVE_WATCH_METHOD,
  liveControlParams,
  liveInputParams,
  liveWatchParams,
  MAX_LIVE_FRAME_CHARACTERS,
  MAX_LIVE_TABS,
  type AgentInfo,
  type LiveController,
  type LiveFrame,
  type LiveInputParams,
  type LiveMethod,
  type LiveTab,
  type LiveUpdate,
  type LiveWatchParams,
} from '@anybrowser/protocol';
import type { DebuggerSend } from './debugger.ts';
import { commandsFor } from './liveInput.ts';
import { TabStream, type ScreencastFrame, type StreamSize } from './tabStream.ts';
import type { TakeOver, TakeOverStorage } from './takeOver.ts';

export const LIVE_TABS_STORAGE_KEY = 'live.tabs';
export const VIEWER_LEASE_MS = 12_000;
const INPUT_TIMEOUT_MS = 10_000;

const TAKE_OVER_FIRST = 'Take control before clicking or typing. Nothing was sent to the tab.';
const NO_ANSWER = 'The page did not react in time. It may be showing a dialog, which you can close in the browser.';

interface RecentTab {
  id: number;
  lastUsedAt: number;
  agent?: string;
}

interface Viewer {
  focusTabId?: number;
  expiresAt: number;
}

export interface LiveTabs {
  get(tabId: number): Promise<chrome.tabs.Tab>;
}

export interface LiveViewOptions {
  tabs: LiveTabs;
  storage: TakeOverStorage;
  takeOver: TakeOver;
  send: DebuggerSend;
  isAttached: (tabId: number) => boolean;
  ownOrigin: string;
  ready?: Promise<void>;
  leaseMs?: number;
}

type Schema<T> = { safeParse: (value: unknown) => { success: true; data: T } | { success: false; error: { message: string } } };

function parse<T>(schema: Schema<T>, method: string, params: unknown): T {
  const parsed = schema.safeParse(params ?? {});
  if (!parsed.success) throw new Error(`Invalid params for ${method}: ${parsed.error.message}`);
  return parsed.data;
}

const USES_TAB = /^(page\..+|cdp\.send|tabs\.(create|navigate|waitFor|duplicate|update)|ask\.show)$/;

function tabIdIn(value: unknown): number | undefined {
  const { tabId, id, tab } = (value ?? {}) as { tabId?: unknown; id?: unknown; tab?: { id?: unknown } };
  return [tabId, tab?.id, id].find((candidate): candidate is number => typeof candidate === 'number');
}

export class LiveView {
  private recent: RecentTab[] = [];
  private revision = Date.now();
  private readonly loaded: Promise<void>;
  private readonly leaseMs: number;
  private readonly viewers = new Map<string, Viewer>();
  private readonly streams = new Map<number, TabStream>();
  private readonly waiting = new Set<() => void>();
  private expiry: ReturnType<typeof setTimeout> | undefined;
  private input: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: LiveViewOptions) {
    this.leaseMs = options.leaseMs ?? VIEWER_LEASE_MS;
    this.loaded = this.load();
  }

  dispatch(method: LiveMethod, params: unknown): Promise<unknown> {
    switch (method) {
      case LIVE_WATCH_METHOD:
        return this.watch(parse(liveWatchParams, method, params));
      case LIVE_CONTROL_METHOD:
        return this.control(parse(liveControlParams, method, params).controller);
      case LIVE_INPUT_METHOD:
        return this.deliver(parse(liveInputParams, method, params));
    }
  }

  async whileUsing<T>(method: string, params: unknown, agent: AgentInfo | null, work: () => Promise<T>): Promise<T> {
    if (!USES_TAB.test(method)) return work();
    const given = tabIdIn(params);
    if (given !== undefined) await this.used(given, agent);
    const result = await work();
    const returned = given === undefined ? tabIdIn(result) : undefined;
    if (returned !== undefined) await this.used(returned, agent);
    return result;
  }

  changed() {
    this.nextRevision();
  }

  tabChanged(tabId: number, change: { url?: string; title?: string; status?: string }) {
    if (!this.recent.some(({ id }) => id === tabId)) return;
    const stream = this.streams.get(tabId);
    if (change.url !== undefined && stream?.picture === 'unavailable') void stream.restart();
    if (change.url !== undefined || change.title !== undefined) this.nextRevision();
    void this.sync();
  }

  tabClosed(tabId: number) {
    this.streams.delete(tabId);
    if (!this.recent.some(({ id }) => id === tabId)) return;
    this.recent = this.recent.filter(({ id }) => id !== tabId);
    this.save();
    this.nextRevision();
  }

  sessionEnded(tabId: number, reason?: string) {
    this.streams.get(tabId)?.ended(reason === 'canceled_by_user');
    void this.sync();
  }

  debuggerEvent(source: { tabId?: number }, method: string, params?: object) {
    if (method !== 'Page.screencastFrame' || source.tabId === undefined) return;
    this.streams.get(source.tabId)?.received(params as ScreencastFrame);
  }

  private async load() {
    await this.options.ready;
    const stored = await this.options.storage.get(LIVE_TABS_STORAGE_KEY).catch(() => ({}) as Record<string, unknown>);
    this.recent = (stored[LIVE_TABS_STORAGE_KEY] as RecentTab[] | undefined) ?? [];
  }

  private save() {
    void this.options.storage.set({ [LIVE_TABS_STORAGE_KEY]: this.recent }).catch(() => undefined);
  }

  private async used(tabId: number, agent: AgentInfo | null) {
    await this.loaded;
    this.remember({ id: tabId, lastUsedAt: Date.now(), ...(agent?.client && { agent: agent.client.name }) });
  }

  private remember(tab: RecentTab) {
    const known = this.recent.some(({ id }) => id === tab.id);
    this.recent = known ? this.recent.map((other) => (other.id === tab.id ? { ...other, ...tab } : other)) : [...this.recent, tab];
    if (this.recent.length > MAX_LIVE_TABS) {
      const oldest = this.recent.reduce((a, b) => (b.lastUsedAt < a.lastUsedAt ? b : a));
      this.recent = this.recent.filter((other) => other !== oldest);
      void this.streams.get(oldest.id)?.show(undefined);
      this.streams.delete(oldest.id);
    }
    this.save();
    this.nextRevision();
    void this.sync();
  }

  private readonly nextRevision = (): number => {
    this.revision++;
    for (const notify of this.waiting) notify();
    return this.revision;
  };

  private async control(controller: LiveController) {
    const now = await this.options.takeOver.set(controller);
    this.nextRevision();
    return { controller: now };
  }

  private async watch({ viewer, tabIds = [], focusTabId, restartTabId, after = 0, waitMs }: LiveWatchParams): Promise<LiveUpdate> {
    await this.loaded;
    this.viewers.set(viewer, { expiresAt: Date.now() + waitMs + this.leaseMs, ...(focusTabId !== undefined && { focusTabId }) });
    for (const id of tabIds) {
      if (!this.recent.some((tab) => tab.id === id)) {
        await this.options.tabs.get(id);
        this.remember({ id, lastUsedAt: Date.now() });
      }
    }
    if (restartTabId !== undefined) void this.streams.get(restartTabId)?.restart();
    await this.sync();
    const since = after > this.revision ? 0 : after;
    await this.changeAfter(since, waitMs);
    return this.update(since);
  }

  private changeAfter(since: number, waitMs: number): Promise<void> {
    if (this.revision > since || waitMs === 0) return Promise.resolve();
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        this.waiting.delete(finish);
        resolve();
      };
      const timer = setTimeout(finish, waitMs);
      this.waiting.add(finish);
    });
  }

  private async update(since: number): Promise<LiveUpdate> {
    const controller = await this.options.takeOver.current();
    const tabs = (await Promise.all(this.recent.map((tab) => this.describe(tab)))).filter((tab) => tab !== undefined);
    const fresh = this.recent
      .map(({ id }) => this.streams.get(id)?.frame)
      .filter((frame) => frame !== undefined && frame.revision > since)
      .sort((a, b) => a!.revision - b!.revision);
    const frames: LiveFrame[] = [];
    let cursor = this.revision;
    let room = MAX_LIVE_FRAME_CHARACTERS;
    for (const frame of fresh) {
      const { revision, ...rest } = frame!;
      if (frames.length && rest.data.length > room) {
        cursor = revision - 1;
        break;
      }
      room -= rest.data.length;
      frames.push(rest);
    }
    return { cursor, controller, tabs, frames };
  }

  private async describe({ id, agent, lastUsedAt }: RecentTab): Promise<LiveTab | undefined> {
    const tab = await this.options.tabs.get(id).catch(() => undefined);
    if (!tab) return undefined;
    return {
      id,
      title: tab.title ?? '',
      url: tab.url || tab.pendingUrl || '',
      picture: this.canShow(tab) ? (this.streams.get(id)?.picture ?? 'streaming') : 'unavailable',
      ...(agent !== undefined && { agent }),
      lastUsedAt,
    };
  }

  private canShow({ url, pendingUrl, discarded }: chrome.tabs.Tab) {
    return !discarded && !url?.startsWith(this.options.ownOrigin) && !pendingUrl?.startsWith(this.options.ownOrigin);
  }

  private wantedSize(tabId: number): StreamSize | undefined {
    if (!this.viewers.size) return undefined;
    return [...this.viewers.values()].some(({ focusTabId }) => focusTabId === tabId) ? 'focus' : 'tile';
  }

  private async sync(): Promise<void> {
    this.forgetExpiredViewers();
    await Promise.all(
      this.recent.map(async ({ id }) => {
        const tab = await this.options.tabs.get(id).catch(() => undefined);
        const size = tab && this.canShow(tab) ? this.wantedSize(id) : undefined;
        if (size === undefined) return void this.streams.get(id)?.show(undefined);
        void this.streamOf(id).show(size);
      }),
    );
  }

  private streamOf(tabId: number): TabStream {
    let stream = this.streams.get(tabId);
    if (!stream) {
      const { send, isAttached } = this.options;
      stream = new TabStream({ tabId, send, isAttached, nextRevision: this.nextRevision });
      this.streams.set(tabId, stream);
    }
    return stream;
  }

  private forgetExpiredViewers() {
    const now = Date.now();
    for (const [key, { expiresAt }] of this.viewers) if (expiresAt <= now) this.viewers.delete(key);
    clearTimeout(this.expiry);
    if (!this.viewers.size) return;
    const next = Math.min(...[...this.viewers.values()].map(({ expiresAt }) => expiresAt));
    this.expiry = setTimeout(() => void this.sync(), next - now + 1);
  }

  private deliver({ tabId, events }: LiveInputParams): Promise<{ delivered: number }> {
    const commands = events.flatMap(commandsFor);
    const delivery = this.input.catch(() => undefined).then(async () => {
      if ((await this.options.takeOver.current()) !== 'user') throw new Error(TAKE_OVER_FIRST);
      const tab = await this.options.tabs.get(tabId);
      if (!this.canShow(tab)) throw new Error('This tab cannot be operated from the live view.');
      await this.inTime(this.sendAll(tabId, commands));
      return { delivered: events.length };
    });
    this.input = delivery;
    return delivery;
  }

  private async sendAll(tabId: number, commands: { method: string; params: Record<string, unknown> }[]) {
    for (const { method, params } of commands) await this.options.send(tabId, method, params);
  }

  private inTime(work: Promise<void>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(NO_ANSWER)), INPUT_TIMEOUT_MS)));
    return Promise.race([work, expired]).finally(() => clearTimeout(timer));
  }
}
