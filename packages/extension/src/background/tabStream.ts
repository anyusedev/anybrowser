import { MAX_LIVE_FRAME_CHARACTERS, type LiveFrame, type LivePicture } from '@anybrowser/protocol';
import type { DebuggerSend } from './debugger.ts';

export type StreamSize = 'tile' | 'focus';

interface Level {
  maxWidth: number;
  maxHeight: number;
  quality: number;
}

const level = (maxSide: number, quality: number): Level => ({ maxWidth: maxSide, maxHeight: maxSide, quality });

const LEVELS: Record<StreamSize, Level[]> = {
  focus: [level(1280, 60), level(1280, 35), level(960, 35), level(720, 30)],
  tile: [level(480, 45), level(480, 25), level(320, 25)],
};
const FRAME_GAP_MS: Record<StreamSize, number> = { focus: 80, tile: 400 };
const STILL_PICTURE_AFTER_MS = 1_000;

export interface ScreencastFrame {
  data: string;
  sessionId: number;
  metadata: { deviceWidth: number; deviceHeight: number };
}

export interface TabStreamOptions {
  tabId: number;
  send: DebuggerSend;
  isAttached: (tabId: number) => boolean;
  nextRevision: () => number;
}

interface LayoutMetrics {
  cssVisualViewport: { clientWidth: number; clientHeight: number };
}

export class TabStream {
  picture: LivePicture = 'streaming';
  frame: (LiveFrame & { revision: number }) | undefined;
  private size: StreamSize | undefined;
  private running: StreamSize | undefined;
  private levelIndex = 0;
  private changes: Promise<void> = Promise.resolve();
  private stillTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly acknowledgements = new Set<ReturnType<typeof setTimeout>>();

  constructor(private readonly options: TabStreamOptions) {}

  show(size: StreamSize | undefined): Promise<void> {
    if (this.picture !== 'streaming') size = undefined;
    if (size === this.size) return this.changes;
    this.size = size;
    this.levelIndex = 0;
    return this.applyNext();
  }

  restart(): Promise<void> {
    this.picture = 'streaming';
    this.size = undefined;
    return Promise.resolve();
  }

  ended(cancelledByUser: boolean) {
    this.running = undefined;
    this.size = undefined;
    this.clearTimers();
    if (cancelledByUser) this.setPicture('stopped');
    else this.options.nextRevision();
  }

  received({ data, sessionId, metadata }: ScreencastFrame) {
    const size = this.running;
    if (size === undefined) return;
    const timer = setTimeout(() => {
      this.acknowledgements.delete(timer);
      void this.options.send(this.options.tabId, 'Page.screencastFrameAck', { sessionId }).catch(() => undefined);
    }, FRAME_GAP_MS[size]);
    this.acknowledgements.add(timer);
    this.keep(size, data, metadata.deviceWidth, metadata.deviceHeight);
  }

  private keep(size: StreamSize, data: string, width: number, height: number) {
    clearTimeout(this.stillTimer);
    if (data.length > MAX_LIVE_FRAME_CHARACTERS) {
      if (this.levelIndex >= LEVELS[size].length - 1) return;
      this.levelIndex++;
      void this.applyNext();
      return;
    }
    this.frame = { tabId: this.options.tabId, data, width, height, revision: this.options.nextRevision() };
  }

  private applyNext(): Promise<void> {
    this.changes = this.changes.then(() => this.apply()).catch(() => this.failed());
    return this.changes;
  }

  private async apply() {
    const { tabId, send, isAttached } = this.options;
    const size = this.size;
    if (this.running !== undefined) {
      this.running = undefined;
      this.clearTimers();
      if (isAttached(tabId)) await send(tabId, 'Page.stopScreencast');
    }
    if (size === undefined) {
      if (isAttached(tabId)) await send(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: false });
      return;
    }
    await send(tabId, 'Page.enable');
    await send(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: true });
    this.running = size;
    await send(tabId, 'Page.startScreencast', { format: 'jpeg', ...LEVELS[size][this.levelIndex] });
    this.stillTimer = setTimeout(() => void this.takeStillPicture(size).catch(() => undefined), STILL_PICTURE_AFTER_MS);
  }

  private async takeStillPicture(size: StreamSize) {
    const { tabId, send } = this.options;
    const { maxWidth, quality } = LEVELS[size][this.levelIndex]!;
    const { cssVisualViewport } = await send<LayoutMetrics>(tabId, 'Page.getLayoutMetrics');
    const { clientWidth: width, clientHeight: height } = cssVisualViewport;
    if (!width || !height) return;
    const scale = Math.min(1, maxWidth / Math.max(width, height));
    const { data } = await send<{ data: string }>(tabId, 'Page.captureScreenshot', { format: 'jpeg', quality, clip: { x: 0, y: 0, width, height, scale } });
    if (this.running === size) this.keep(size, data, width, height);
  }

  private failed() {
    this.running = undefined;
    this.size = undefined;
    this.clearTimers();
    this.setPicture('unavailable');
  }

  private setPicture(picture: LivePicture) {
    this.picture = picture;
    this.options.nextRevision();
  }

  private clearTimers() {
    clearTimeout(this.stillTimer);
    for (const timer of this.acknowledgements) clearTimeout(timer);
    this.acknowledgements.clear();
  }
}
