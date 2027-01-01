import { ASK_SHOW_METHOD, isAskMethod, type LiveController } from '@anybrowser/protocol';

export const CONTROLLER_STORAGE_KEY = 'live.controller';
export const HAND_BACK_MESSAGE = 'HAND_BACK';
export const PAUSED_CALL_WAIT_MS = 20_000;

const HOW_TO_RESUME = 'They hand it back in the live view or in the anybrowser side panel.';
export const STILL_PAUSED = `The user has taken control of this browser and agents are paused. Nothing was done. ${HOW_TO_RESUME} Wait for them, or ask them in your own window.`;
export const JUST_RESUMED = 'The user had control of this browser until just now and may have changed things. Nothing was done. Look at the page again, then decide what to do next.';
export const INTERRUPTED = `The user took control of this browser while this was running. It may or may not have finished. ${HOW_TO_RESUME} Look at the page again after that.`;

export interface TakeOverStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export interface TakeOverOptions {
  ready?: Promise<void>;
  onChange?: (controller: LiveController) => void;
  waitMs?: number;
}

const isPausedByTakeOver = (method: string) => !isAskMethod(method) || method === ASK_SHOW_METHOD;

export class TakeOver {
  private controller: LiveController = 'agent';
  private readonly loaded: Promise<void>;
  private readonly waitMs: number;
  private readonly waiting = new Set<() => void>();
  private readonly interrupts = new Set<() => void>();

  constructor(
    private readonly storage: TakeOverStorage,
    private readonly options: TakeOverOptions = {},
  ) {
    this.waitMs = options.waitMs ?? PAUSED_CALL_WAIT_MS;
    this.loaded = this.load();
  }

  async current(): Promise<LiveController> {
    await this.loaded;
    return this.controller;
  }

  async set(controller: LiveController): Promise<LiveController> {
    await this.loaded;
    if (controller === this.controller) return controller;
    this.controller = controller;
    for (const notify of controller === 'user' ? this.interrupts : this.waiting) notify();
    await this.storage.set({ [CONTROLLER_STORAGE_KEY]: controller });
    this.options.onChange?.(controller);
    return controller;
  }

  async run<T>(method: string, work: () => Promise<T>): Promise<T> {
    await this.loaded;
    if (!isPausedByTakeOver(method)) return work();
    if (this.controller === 'user') throw new Error((await this.handedBack()) ? JUST_RESUMED : STILL_PAUSED);
    let interrupt = () => {};
    const interrupted = new Promise<never>((_, reject) => (interrupt = () => reject(new Error(INTERRUPTED))));
    this.interrupts.add(interrupt);
    try {
      return await Promise.race([work(), interrupted]);
    } finally {
      this.interrupts.delete(interrupt);
    }
  }

  private async load() {
    await this.options.ready;
    const stored = await this.storage.get(CONTROLLER_STORAGE_KEY).catch(() => ({}) as Record<string, unknown>);
    if (stored[CONTROLLER_STORAGE_KEY] !== 'user') return;
    this.controller = 'user';
    this.options.onChange?.('user');
  }

  private handedBack(): Promise<boolean> {
    return new Promise((resolve) => {
      const finish = (handedBack: boolean) => {
        clearTimeout(timer);
        this.waiting.delete(resume);
        resolve(handedBack);
      };
      const resume = () => finish(true);
      const timer = setTimeout(() => finish(false), this.waitMs);
      this.waiting.add(resume);
    });
  }
}
