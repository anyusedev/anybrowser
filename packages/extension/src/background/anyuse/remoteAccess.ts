import {
  ANYUSE_CLOSE,
  ANYUSE_CONNECT_PATH,
  ANYUSE_MAX_MESSAGE_BYTES,
  ANYUSE_SERVICES,
  methodsOfServices,
  PROTOBUF_SUBPROTOCOL,
  type AgentInfo,
  type AnyusePairing,
} from '@anybrowser/protocol';
import { BridgeClient } from '../bridgeClient.ts';
import { greet } from './greeting.ts';
import type { DeviceKeys } from './keyStore.ts';
import { pairingOutcome, startPairing } from './pairing.ts';
import type { AnyuseProblem, AnyuseStatus } from './status.ts';

export const ANYUSE_DEVICE_KEY = 'anyuseDevice';
export const ANYUSE_PAIRING_KEY = 'anyusePairing';

const MAX_BACKOFF_MS = 60_000;
const MAX_QUIET_PINGS = 3;

interface Device {
  deviceId: string;
  name: string;
  mcpUrl: string;
  on: boolean;
  problem?: AnyuseProblem;
  outdated?: string;
}

interface OpenPairing extends Pick<AnyusePairing, 'code' | 'secret' | 'url' | 'pollEveryMs'> {
  expiresAt: number;
}

type Area = Pick<chrome.storage.StorageArea, 'get' | 'set' | 'remove'>;
type Dispatch = (method: string, params: unknown, agent: AgentInfo | null) => Promise<unknown>;

export interface RemoteAccessDeps {
  url: string;
  version: string;
  dispatch: Dispatch;
  keys: DeviceKeys;
  local: Area;
  session: Area;
  fetch: typeof fetch;
  describe: () => Promise<{ name: string; platform: string }>;
  openPage: (url: string) => void;
  onStatus: (status: AnyuseStatus) => void;
  keepAwake?: () => void;
}

const connectAddress = (url: string) => {
  const address = new URL(ANYUSE_CONNECT_PATH, url);
  address.protocol = address.protocol === 'http:' ? 'ws:' : 'wss:';
  return address;
};

export function onlyRemoteMethods(dispatch: Dispatch, host: string): Dispatch {
  const allowed = new Set(methodsOfServices(ANYUSE_SERVICES));
  return (method, params, agent) => {
    if (!allowed.has(method)) return Promise.reject(new Error(`Unknown method: ${method}`));
    return dispatch(method, params, agent && { ...agent, project: { name: 'anyuse', path: host } });
  };
}

export class RemoteAccess {
  private readonly client: BridgeClient;
  private readonly host: string;
  private device?: Device;
  private pairing?: OpenPairing;
  private pairingRun = 0;
  private pollingRun?: number;
  private problem?: AnyuseProblem;
  private ready?: Promise<void>;

  constructor(private readonly deps: RemoteAccessDeps) {
    const address = connectAddress(deps.url);
    this.host = address.host;
    this.client = new BridgeClient(address.href, onlyRemoteMethods(deps.dispatch, this.host), () => this.changed(), {
      subprotocols: [PROTOBUF_SUBPROTOCOL],
      services: ANYUSE_SERVICES,
      anonymous: true,
      greet: (ws) => this.greet(ws),
      reconnectsAfter: (code) => this.reconnectsAfter(code),
      maxBackoffMs: MAX_BACKOFF_MS,
      maxQuietPings: MAX_QUIET_PINGS,
      maxMessageBytes: ANYUSE_MAX_MESSAGE_BYTES,
      keepAwake: deps.keepAwake,
    });
  }

  get status(): AnyuseStatus {
    if (this.pairing) return { state: 'pairing', code: this.pairing.code, approvalUrl: this.pairing.url };
    const { device } = this;
    if (!device?.on || device.outdated) {
      const problem = device?.outdated ? 'outdated' : (this.problem ?? device?.problem);
      return { state: 'off', ...(problem && { problem }) };
    }
    return { state: this.client.status.state === 'connected' ? 'connected' : 'connecting', name: device.name, mcpUrl: device.mcpUrl };
  }

  whenIdle(): Promise<void> {
    return this.client.whenIdle();
  }

  announceReload(): Promise<void> {
    return this.client.announceReload();
  }

  async resume(): Promise<void> {
    await this.load();
    if (this.pairing) return this.waitForApproval();
    this.open();
  }

  async connect(): Promise<void> {
    await this.load();
    if (this.pairing || this.status.state !== 'off') return;
    this.problem = undefined;
    if (this.device && (await this.deps.keys.load())) {
      await this.saveDevice({ ...this.device, on: true, problem: undefined, outdated: undefined });
      return this.open();
    }
    await this.pair();
  }

  async disconnect(): Promise<void> {
    this.turnOff();
    await this.load();
    this.turnOff();
    if (this.pairing) {
      await this.endPairing();
      await this.deps.keys.remove();
    }
    if (this.device) await this.saveDevice({ ...this.device, on: false, problem: undefined });
    else this.changed();
  }

  private turnOff() {
    this.pairingRun++;
    if (this.device) this.device = { ...this.device, on: false };
    this.client.disconnect(ANYUSE_CLOSE.turnedOff, 'Turned off');
  }

  private open() {
    if (this.device?.on && !this.device.outdated) this.client.connectUnlessWaiting();
  }

  private load(): Promise<void> {
    this.ready ??= this.readStored().catch((error: unknown) => {
      this.ready = undefined;
      throw error;
    });
    return this.ready;
  }

  private async readStored() {
    const { local, session, version } = this.deps;
    const device = (await local.get(ANYUSE_DEVICE_KEY))[ANYUSE_DEVICE_KEY] as Device | undefined;
    this.device = device && { ...device, outdated: device.outdated === version ? version : undefined };
    this.pairing = (await session.get(ANYUSE_PAIRING_KEY))[ANYUSE_PAIRING_KEY] as OpenPairing | undefined;
    this.changed();
  }

  private changed() {
    this.deps.onStatus(this.status);
  }

  private async saveDevice(device: Device) {
    this.device = device;
    this.changed();
    await this.deps.local.set({ [ANYUSE_DEVICE_KEY]: device });
  }

  private async forgetDevice(problem: AnyuseProblem) {
    this.device = undefined;
    this.problem = problem;
    this.changed();
    await Promise.all([this.deps.local.remove(ANYUSE_DEVICE_KEY), this.deps.keys.remove()]);
  }

  private async pair() {
    const run = ++this.pairingRun;
    try {
      const key = await this.deps.keys.create().catch(() => undefined);
      if (!key) return this.fail('outdated');
      const pairing = await startPairing(this.deps, { publicKey: key.publicKey, ...(await this.deps.describe()) });
      if (run !== this.pairingRun) return;
      const { code, secret, url, pollEveryMs, expiresInMs } = pairing;
      this.pairing = { code, secret, url, pollEveryMs, expiresAt: Date.now() + expiresInMs };
      await this.deps.session.set({ [ANYUSE_PAIRING_KEY]: this.pairing });
      if (run !== this.pairingRun) return;
      this.changed();
      this.deps.openPage(url);
    } catch {
      if (run === this.pairingRun) this.fail('unreachable');
      return;
    }
    void this.waitForApproval();
  }

  private fail(problem: AnyuseProblem) {
    this.problem = problem;
    this.changed();
  }

  private async endPairing() {
    this.pairing = undefined;
    await this.deps.session.remove(ANYUSE_PAIRING_KEY);
  }

  private async waitForApproval() {
    const run = this.pairingRun;
    if (this.pollingRun === run) return;
    this.pollingRun = run;
    try {
      await this.poll(run);
    } finally {
      if (this.pollingRun === run) this.pollingRun = undefined;
    }
  }

  private async poll(run: number) {
    while (this.pairing && run === this.pairingRun) {
      const { secret, expiresAt, pollEveryMs } = this.pairing;
      const outcome = await pairingOutcome(this.deps, secret).catch(() => undefined);
      if (run !== this.pairingRun) return;
      if (outcome?.status === 'approved') {
        const { deviceId, name, mcpUrl } = outcome;
        this.pairing = undefined;
        await this.saveDevice({ deviceId, name, mcpUrl, on: true });
        await this.endPairing();
        return this.open();
      }
      if (outcome?.status === 'denied' || outcome?.status === 'expired' || Date.now() > expiresAt) {
        await this.endPairing();
        return this.forgetDevice('declined');
      }
      await new Promise((resolve) => setTimeout(resolve, pollEveryMs));
      await this.keepWorkerAwake();
    }
  }

  private async keepWorkerAwake() {
    await this.deps.session.get(ANYUSE_PAIRING_KEY);
  }

  private async greet(ws: WebSocket) {
    const { name } = await greet(ws, this.host, () => this.identify());
    if (this.device?.on && this.device.name !== name) await this.saveDevice({ ...this.device, name });
  }

  private async identify() {
    const key = await this.deps.keys.load();
    if (!this.device) throw new Error('This browser is not paired.');
    if (key) return { deviceId: this.device.deviceId, sign: key.sign };
    await this.forgetDevice('removed');
    throw new Error('The key of this browser is gone.');
  }

  private reconnectsAfter(code: number): boolean {
    const { device } = this;
    if (!device?.on) return false;
    if (code === ANYUSE_CLOSE.removed) void this.forgetDevice('removed');
    else if (code === ANYUSE_CLOSE.replaced) void this.saveDevice({ ...device, on: false, problem: 'replaced' });
    else if (code === ANYUSE_CLOSE.outdated) void this.saveDevice({ ...device, outdated: this.deps.version });
    else return true;
    return false;
  }
}
