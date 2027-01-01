import { encodeParams, encodeResult, rpcForMethod, rpcNameOf, servicesFor } from './api.ts';
import type { Browser } from './browsers.ts';
import { extensionCodec, PROTOBUF_SUBPROTOCOL, serverCodec } from './codec.ts';
import type { AgentSession, ExtensionToServer, HelloMessage, ServerToExtension } from './messages.ts';
import { firefoxSamples, samples, type Samples } from './samples.ts';

const base64 = (bytes: Uint8Array | string) => Buffer.from(bytes).toString('base64');

function calls(browser: Browser, source: Samples) {
  const services = new Set(servicesFor(browser));
  return Object.entries(source).map(([method, { params, results }]) => {
    const rpc = rpcForMethod(method, services)!;
    return {
      browser,
      method,
      rpc: rpcNameOf(rpc),
      params: { json: params, bytes: base64(encodeParams(rpc, params)) },
      results: results.map((result) => ({ json: result, bytes: base64(encodeResult(rpc, result)) })),
    };
  });
}

const hello: HelloMessage = { type: 'hello', protocolVersion: 1, extensionVersion: '1.0.0', userAgent: 'test', browser: 'chrome', instanceId: 'abc', label: 'Chrome', name: 'Work' };
const agent = {
  serverVersion: '1.0.0',
  client: { name: 'claude-code', version: '2.0' },
  sessionId: 's1',
  startedAt: 1789000000000,
  project: { name: 'site', path: '/work/site' },
};
const session: AgentSession = {
  ...agent,
  activity: { lastUsedAt: 1789000000001, lastTool: 'tabs.list', calls: 0, instances: [{ browser: 'chrome', instanceId: 'abc' }] },
};
const { instanceId: _instanceId, label: _label, name: _name, ...anonymous } = hello;

const fromExtension: ExtensionToServer[] = [hello, anonymous, { type: 'ping' }, { type: 'reloading' }, { type: 'response', id: '1', ok: false, error: 'No' }];
const fromServer: ServerToExtension[] = [
  { type: 'pong' },
  { type: 'agents', agents: [] },
  { type: 'agents', agents: [session, { serverVersion: '1.0.0', client: null }] },
  { type: 'request', id: '1', method: 'tabs.close', params: { tabIds: [1, 2] } },
  { type: 'request', id: '2', method: 'tabs.list', params: {}, agent },
];

export function fixtures() {
  const services = servicesFor('chrome');
  const extension = extensionCodec(PROTOBUF_SUBPROTOCOL, services);
  const server = serverCodec(PROTOBUF_SUBPROTOCOL);
  const extensionFrames = fromExtension.map((message) => ({ message, frame: base64(extension.encode(message)) }));
  server.decode(extension.encode(hello));
  return {
    services,
    calls: [...calls('chrome', samples), ...calls('firefox', firefoxSamples)],
    extensionFrames: extensionFrames.map(({ message, frame }) => ({ message: message.type === 'hello' ? { ...message, services } : message, frame })),
    serverFrames: fromServer.map((message) => ({ message, frame: base64(server.encode(message)) })),
  };
}
