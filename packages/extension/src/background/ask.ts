import {
  ASK_CANCEL_METHOD,
  ASK_SHOW_METHOD,
  ASK_WAIT_METHOD,
  askCancelParams,
  askShowParams,
  askWaitParams,
  type AgentInfo,
  type AskAnswer,
  type AskCancelled,
  type AskCancelParams,
  type AskMethod,
  type AskShowParams,
  type AskShown,
  type AskState,
  type AskWaitParams,
} from '@anybrowser/protocol';
import { t, textDirection } from '../i18n/messages.ts';
import theme from '../theme.css?raw';
import { readPopover, removePopover, showPopover, type PopoverAnswer, type PopoverContent } from './popover.ts';

export interface PagePrompt {
  show(tabId: number, content: PopoverContent): Promise<void>;
  read(tabId: number, askId: string): Promise<PopoverAnswer>;
  remove(tabId: number, askId: string): Promise<boolean>;
  reveal?(askId: string): Promise<void>;
  tabAskedAbout?(tabId: number): number | undefined;
}

export function scriptingPrompt(scripting: typeof chrome.scripting): PagePrompt {
  const run = async <A, R>(tabId: number, func: (arg: A) => R, arg: A): Promise<R | undefined> => {
    const [frame] = await scripting.executeScript({ target: { tabId }, func: func as (arg: unknown) => unknown, args: [arg] });
    return frame?.result as R | undefined;
  };
  return {
    async show(tabId, content) {
      await run(tabId, showPopover, content);
    },
    async read(tabId, askId) {
      return (await run(tabId, readPopover, askId)) ?? 'gone';
    },
    async remove(tabId, askId) {
      return (await run(tabId, removePopover, askId)) === true;
    },
  };
}

interface Ask {
  askId: string;
  tabId: number;
  answer: AskAnswer;
  finishedAt?: number;
}

export interface AskTabs {
  get(tabId: number): Promise<chrome.tabs.Tab>;
  query(query: chrome.tabs.QueryInfo): Promise<chrome.tabs.Tab[]>;
  update(tabId: number, props: chrome.tabs.UpdateProperties): Promise<chrome.tabs.Tab | undefined>;
}

export interface AskNotifier {
  show(askId: string, from: string, content: { title?: string; message: string; url: string }): void;
  clear(askId: string): void;
}

export interface AskManagerOptions {
  prompt?: PagePrompt;
  tabs: AskTabs;
  focusWindow?: (windowId: number) => Promise<unknown>;
  notifier?: AskNotifier;
  now?: () => number;
  pollMs?: number;
  newId?: () => string;
}

const POLL_MS = 250;
const popoverTheme = theme.replaceAll(':root', '.card');
const KEEP_FINISHED_MS = 10 * 60_000;
const UNSUPPORTED = 'This browser cannot show questions in its pages. Ask the user in the browser chat or in your own window instead.';

const agentName = (agent: AgentInfo | null) => agent?.client?.name ?? t('askYourAgent');
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function parse<T>(schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false; error: { message: string } } }, method: string, params: unknown): T {
  const parsed = schema.safeParse(params ?? {});
  if (!parsed.success) throw new Error(`Invalid params for ${method}: ${parsed.error.message}`);
  return parsed.data;
}

export class AskManager {
  private readonly asks = new Map<string, Ask>();
  private readonly now: () => number;
  private readonly pollMs: number;
  private readonly newId: () => string;

  constructor(private readonly options: AskManagerOptions) {
    this.now = options.now ?? Date.now;
    this.pollMs = options.pollMs ?? POLL_MS;
    this.newId = options.newId ?? (() => crypto.randomUUID());
  }

  async dispatch(method: AskMethod, params: unknown, agent: AgentInfo | null): Promise<AskShown | AskState | AskCancelled> {
    switch (method) {
      case ASK_SHOW_METHOD:
        return this.show(parse(askShowParams, method, params), agent);
      case ASK_WAIT_METHOD:
        return this.wait(parse(askWaitParams, method, params));
      case ASK_CANCEL_METHOD:
        return this.cancel(parse(askCancelParams, method, params));
    }
  }

  tabClosed(tabId: number) {
    for (const ask of this.asks.values()) {
      if (ask.tabId !== tabId || ask.answer !== 'pending') continue;
      this.finish(ask, 'tabClosed');
      void this.options.prompt?.remove(tabId, ask.askId).catch(() => undefined);
    }
  }

  async reveal(askId: string): Promise<void> {
    const ask = this.asks.get(askId);
    if (!ask) return;
    const tab = await this.options.tabs.update(ask.tabId, { active: true }).catch(() => undefined);
    if (tab) await this.options.focusWindow?.(tab.windowId).catch(() => undefined);
    await this.options.prompt?.reveal?.(askId).catch(() => undefined);
  }

  async show(params: AskShowParams, agent: AgentInfo | null): Promise<AskShown> {
    const prompt = this.options.prompt;
    if (!prompt) throw new Error(UNSUPPORTED);
    this.forgetOld();
    const tab = await this.targetTab(params.tabId);
    const busy = [...this.asks.values()].find((ask) => ask.tabId === tab.id && ask.answer === 'pending');
    if (busy) throw new Error(`Tab ${tab.id} is already showing a question. Wait for its answer or ask in another tab.`);

    await this.options.tabs.update(tab.id!, { active: true });
    await this.options.focusWindow?.(tab.windowId).catch(() => undefined);

    const askId = this.newId();
    const from = agentName(agent);
    await prompt.show(tab.id!, {
      askId,
      heading: t('askFrom', from),
      message: params.message,
      confirmLabel: params.confirmLabel ?? t('askConfirm'),
      cancelLabel: params.cancelLabel ?? t('askCancel'),
      confirmedText: t('askConfirmed', from),
      cancelledText: t('askCancelled', from),
      dragHint: t('askDragHint'),
      dir: textDirection(),
      themeCss: popoverTheme,
      ...(params.title !== undefined && { title: params.title }),
    });
    this.asks.set(askId, { askId, tabId: tab.id!, answer: 'pending' });
    this.options.notifier?.show(askId, from, { message: params.message, url: tab.url ?? '', ...(params.title !== undefined && { title: params.title }) });
    return { askId, tab: { id: tab.id!, title: tab.title ?? '', url: tab.url ?? '' } };
  }

  async wait({ askId, waitMs }: AskWaitParams): Promise<AskState> {
    const ask = this.asks.get(askId);
    if (!ask) return { answer: 'expired' };
    const deadline = this.now() + waitMs;
    for (;;) {
      if (ask.answer !== 'pending') return { answer: ask.answer };
      await this.check(ask);
      if (ask.answer !== 'pending' || this.now() >= deadline) return { answer: ask.answer };
      await sleep(Math.min(this.pollMs, Math.max(0, deadline - this.now())));
    }
  }

  async cancel({ askId }: AskCancelParams): Promise<AskCancelled> {
    const ask = this.asks.get(askId);
    if (!ask) return { removed: false };
    const pending = ask.answer === 'pending';
    if (pending) this.finish(ask, 'cancelled');
    const removed = await this.options.prompt?.remove(ask.tabId, askId).catch(() => false);
    return { removed: pending && removed === true };
  }

  private async check(ask: Ask) {
    const seen = await this.options.prompt!.read(ask.tabId, ask.askId).catch(() => 'gone' as const);
    if (ask.answer !== 'pending' || seen === 'pending') return;
    if (seen !== 'gone') return this.finish(ask, seen);
    const open = await this.options.tabs.get(ask.tabId).then(
      () => true,
      () => false,
    );
    this.finish(ask, open ? 'navigated' : 'tabClosed');
  }

  private finish(ask: Ask, answer: AskAnswer) {
    ask.answer = answer;
    ask.finishedAt = this.now();
    this.options.notifier?.clear(ask.askId);
  }

  private forgetOld() {
    for (const [askId, ask] of this.asks) {
      if (ask.finishedAt !== undefined && this.now() - ask.finishedAt > KEEP_FINISHED_MS) this.asks.delete(askId);
    }
  }

  private async targetTab(tabId: number | undefined): Promise<chrome.tabs.Tab> {
    if (tabId !== undefined) return this.options.tabs.get(tabId);
    const [active] = await this.options.tabs.query({ active: true, lastFocusedWindow: true });
    if (active?.id === undefined) throw new Error('No tab is active. Pass tabId.');
    const askedAbout = this.options.prompt?.tabAskedAbout?.(active.id);
    return askedAbout === undefined ? active : this.options.tabs.get(askedAbout);
  }
}

const NOTIFICATION_PREFIX = 'anybrowser-ask:';
const NOTIFICATION_ICON = 'icons/icon-128.png';

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
};

export type NotificationOptionsAdapter = <T extends object>(options: T) => T;

function quietly(action: () => Promise<unknown>) {
  try {
    void action().catch(() => undefined);
  } catch {
    return;
  }
}

export function chromeAskNotifier(
  notifications: typeof chrome.notifications,
  reveal: (askId: string) => void,
  supported: NotificationOptionsAdapter = (options) => options,
): AskNotifier {
  notifications.onClicked.addListener((id) => {
    if (!id.startsWith(NOTIFICATION_PREFIX)) return;
    reveal(id.slice(NOTIFICATION_PREFIX.length));
    quietly(() => notifications.clear(id));
  });
  return {
    show(askId, from, { title, message, url }) {
      quietly(() =>
        notifications.create(
          `${NOTIFICATION_PREFIX}${askId}`,
          supported({
            type: 'basic' as const,
            iconUrl: chrome.runtime.getURL(NOTIFICATION_ICON),
            title: t('askNotificationTitle', from),
            message: title ?? message,
            contextMessage: hostOf(url),
            requireInteraction: true,
          }),
        ),
      );
    },
    clear(askId) {
      quietly(() => notifications.clear(`${NOTIFICATION_PREFIX}${askId}`));
    },
  };
}
