export interface HostContext {
  theme?: 'light' | 'dark';
  displayMode?: string;
  availableDisplayModes?: string[];
  styles?: { variables?: Record<string, string | undefined> };
  safeAreaInsets?: { top: number; right: number; bottom: number; left: number };
}

export interface ToolResult {
  isError?: boolean;
  content?: { type: string; text?: string }[];
}

interface Message {
  jsonrpc: '2.0';
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { message?: string };
}

interface Pending {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
}

const PROTOCOL_VERSION = '2026-01-26';

export const textsOf = (result: ToolResult) => (result.content ?? []).flatMap(({ text }) => (text === undefined ? [] : [text]));

export class Host {
  context: HostContext = {};
  onContext: () => void = () => {};
  onToolResult: (result: ToolResult) => void = () => {};
  onTeardown: () => void = () => {};
  private nextId = 1;
  private readonly pending = new Map<number | string, Pending>();

  async connect(version: string) {
    window.addEventListener('message', (event) => {
      if (event.source === window.parent) this.receive(event.data as Message);
    });
    const { hostContext } = (await this.request('ui/initialize', {
      appInfo: { name: 'anybrowser live view', version },
      appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] },
      protocolVersion: PROTOCOL_VERSION,
    })) as { hostContext?: HostContext };
    this.updateContext(hostContext ?? {});
    this.notify('ui/notifications/initialized');
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<string> {
    const result = (await this.request('tools/call', { name, arguments: args })) as ToolResult;
    const texts = textsOf(result);
    if (result.isError) throw new Error(texts.join('\n') || 'The browser did not answer.');
    return texts.at(-1) ?? '';
  }

  async requestDisplayMode(mode: 'inline' | 'fullscreen') {
    const { mode: displayMode } = (await this.request('ui/request-display-mode', { mode })) as { mode: string };
    this.updateContext({ displayMode });
  }

  reportHeight(height: number) {
    this.notify('ui/notifications/size-changed', { height });
  }

  private request(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.post({ id, method, params });
    });
  }

  private notify(method: string, params: Record<string, unknown> = {}) {
    this.post({ method, params });
  }

  private post(message: Omit<Message, 'jsonrpc'>) {
    window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*');
  }

  private updateContext(change: HostContext) {
    this.context = { ...this.context, ...change };
    this.onContext();
  }

  private receive(message: Message) {
    if (message?.jsonrpc !== '2.0') return;
    if (message.method === undefined) return this.settle(message);
    const params = message.params ?? {};
    if (message.method === 'ui/notifications/host-context-changed') this.updateContext(params as HostContext);
    if (message.method === 'ui/notifications/tool-result') this.onToolResult(params as ToolResult);
    if (message.method === 'ui/resource-teardown') this.onTeardown();
    if (message.id === undefined) return;
    const isKnown = message.method === 'ping' || message.method === 'ui/resource-teardown';
    this.post(isKnown ? { id: message.id, result: {} } : { id: message.id, error: { code: -32601, message: 'Method not found' } as Message['error'] });
  }

  private settle({ id, result, error }: Message) {
    const pending = id === undefined ? undefined : this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id!);
    if (error) pending.reject(new Error(error.message ?? 'The app refused this.'));
    else pending.resolve(result);
  }
}
