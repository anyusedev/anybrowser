import {
  EXTENSION_SUBPROTOCOLS,
  extensionCodec,
  PROTOCOL_VERSION,
  REPLACED_CLOSE_CODE,
  servicesFor,
  type AgentInfo,
  type AgentSession,
  type ExtensionCodec,
  type ExtensionToServer,
} from '@anybrowser/protocol';
import { browserLabel, detectBrowser, instanceId, instanceName, newInstanceId, storeInstanceId } from './browser.ts';

export type ConnectionState = 'connecting' | 'connected' | 'disconnected';

export interface ConnectionStatus {
  state: ConnectionState;
  url: string;
  since: number;
  agents: AgentSession[];
  instanceId?: string;
}

export interface BridgeClientOptions {
  keepAwake?: () => void;
  subprotocols?: string[];
  services?: readonly string[];
  anonymous?: boolean;
  greet?: (ws: WebSocket) => Promise<void>;
  reconnectsAfter?: (closeCode: number) => boolean;
  maxBackoffMs?: number;
  maxQuietPings?: number;
  maxMessageBytes?: number;
}

const KEEPALIVE_MS = 20_000; // < 30s idle limit for MV3 service workers
const MAX_BACKOFF_MS = 10_000;
const RELOAD_ANNOUNCE_WAIT_MS = 500;
const CONNECTION_LOST_CODE = 1006;

export const answerTooLargeMessage = (bytes: number, limit: number) => {
  const megabytes = (size: number) => (size / (1024 * 1024)).toFixed(1);
  return `The answer is too large to send: ${megabytes(bytes)} MB, and at most ${megabytes(limit)} MB fits. Ask for less, such as a JPEG screenshot of only the visible part, or a script result with only the fields you need.`;
};

export class BridgeClient {
  private ws?: WebSocket;
  private codec?: ExtensionCodec;
  private keepalive?: ReturnType<typeof setInterval>;
  private retry?: ReturnType<typeof setTimeout>;
  private backoff = 1000;
  private quietPings = 0;
  private inFlight = 0;
  private idleWaiters: (() => void)[] = [];
  private instance?: string;
  private _status: ConnectionStatus;

  constructor(
    private readonly url: string,
    private readonly dispatch: (method: string, params: unknown, agent: AgentInfo | null) => Promise<unknown>,
    private readonly onStatus: (status: ConnectionStatus) => void = () => {},
    private readonly options: BridgeClientOptions = {},
  ) {
    this._status = { state: 'disconnected', url, since: Date.now(), agents: [] };
  }

  get status(): ConnectionStatus {
    return this.instance === undefined ? this._status : { ...this._status, instanceId: this.instance };
  }

  whenIdle(): Promise<void> {
    if (this.inFlight === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  async announceReload(): Promise<void> {
    const ws = this.ws;
    if (ws?.readyState !== WebSocket.OPEN) return;
    this.send({ type: 'reloading' });
    const deadline = Date.now() + RELOAD_ANNOUNCE_WAIT_MS;
    while (ws.readyState === WebSocket.OPEN && ws.bufferedAmount > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  connect() {
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;
    this.stopRetrying();
    clearInterval(this.keepalive);
    this.setState('connecting');
    const ws = new WebSocket(this.url, this.options.subprotocols ?? EXTENSION_SUBPROTOCOLS);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.codec = undefined;

    ws.onopen = () => {
      const { greet } = this.options;
      if (!greet) return this.opened(ws);
      greet(ws).then(
        () => this.opened(ws),
        () => ws.close(),
      );
    };

    ws.onclose = (event) => this.closed(ws, event.code);
  }

  connectUnlessWaiting() {
    if (!this.retry) this.connect();
  }

  disconnect(code: number, reason: string) {
    const ws = this.ws;
    this.stopRetrying();
    clearInterval(this.keepalive);
    this.ws = undefined;
    this.backoff = 1000;
    ws?.close(code, reason);
    this.setState('disconnected');
  }

  reintroduce() {
    if (this.ws?.readyState === WebSocket.OPEN) void this.sendHello();
  }

  private opened(ws: WebSocket) {
    if (this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
    this.backoff = 1000;
    this.quietPings = 0;
    const codec = extensionCodec(ws.protocol, this.options.services ?? servicesFor(detectBrowser(chrome.runtime.getURL(''))));
    this.codec = codec;
    ws.onmessage = (event) => {
      this.quietPings = 0;
      void this.handle(ws, codec, event.data);
    };
    void this.sendHello();
    this.keepalive = setInterval(() => this.keepAlive(ws), KEEPALIVE_MS);
    this.setState('connected');
  }

  private keepAlive(ws: WebSocket) {
    const { maxQuietPings = Infinity, keepAwake } = this.options;
    if (this.quietPings >= maxQuietPings) {
      ws.close();
      return this.closed(ws, CONNECTION_LOST_CODE);
    }
    this.quietPings++;
    this.send({ type: 'ping' });
    keepAwake?.();
  }

  private closed(ws: WebSocket, code: number) {
    if (this.ws !== ws) return;
    clearInterval(this.keepalive);
    if (code === REPLACED_CLOSE_CODE && !this.options.anonymous) this.takeNewInstanceId();
    this.ws = undefined;
    this.setState('disconnected');
    if (this.options.reconnectsAfter?.(code) === false) return;
    this.retry = setTimeout(() => this.connect(), this.backoff);
    this.backoff = Math.min(this.backoff * 2, this.options.maxBackoffMs ?? MAX_BACKOFF_MS);
  }

  private stopRetrying() {
    clearTimeout(this.retry);
    this.retry = undefined;
  }

  private async sendHello() {
    const extensionUrl = chrome.runtime.getURL('');
    const introduction = {
      type: 'hello',
      protocolVersion: PROTOCOL_VERSION,
      extensionVersion: chrome.runtime.getManifest().version,
      userAgent: navigator.userAgent,
      browser: detectBrowser(extensionUrl),
      label: browserLabel(extensionUrl, navigator.userAgent, 'brave' in navigator),
    } as const;
    if (this.options.anonymous) return this.send(introduction);
    this.instance ??= await instanceId(chrome.storage.local).catch(() => newInstanceId());
    this.send({
      ...introduction,
      instanceId: this.instance,
      name: await instanceName(chrome.storage.local).catch(() => undefined),
    });
  }

  private takeNewInstanceId() {
    this.instance = newInstanceId();
    void storeInstanceId(chrome.storage.local, this.instance).catch(() => undefined);
  }

  private async handle(ws: WebSocket, codec: ExtensionCodec, frame: string | ArrayBuffer) {
    const msg = codec.decode(typeof frame === 'string' ? frame : new Uint8Array(frame));
    if (!msg) return;
    if (msg.type === 'agents') {
      this._status = { ...this._status, agents: msg.agents };
      this.onStatus(this.status);
      return;
    }
    const answer = (message: ExtensionToServer) => {
      if (this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
      const frame = codec.encode(message);
      const { maxMessageBytes = Infinity } = this.options;
      if (message.type === 'response' && frame.length > maxMessageBytes) {
        ws.send(codec.encode({ type: 'response', id: message.id, ok: false, error: answerTooLargeMessage(frame.length, maxMessageBytes) }));
      } else {
        ws.send(frame);
      }
    };
    if (msg.type === 'unreadable') return answer({ type: 'response', id: msg.id, ok: false, error: msg.error });
    if (msg.type !== 'request') return;
    this.inFlight++;
    try {
      const result = await this.dispatch(msg.method, msg.params, msg.agent ?? null);
      answer({ type: 'response', id: msg.id, ok: true, result: result ?? null });
    } catch (err) {
      answer({ type: 'response', id: msg.id, ok: false, error: err instanceof Error ? err.message : String(err) });
    } finally {
      this.inFlight--;
      if (this.inFlight === 0) this.idleWaiters.splice(0).forEach((resolve) => resolve());
    }
  }

  private send(msg: ExtensionToServer) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(this.codec!.encode(msg));
  }

  private setState(state: ConnectionState) {
    if (this._status.state === state) return;
    this._status = { state, url: this.url, since: Date.now(), agents: [] };
    this.onStatus(this.status);
  }
}
