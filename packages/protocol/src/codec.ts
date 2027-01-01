import { create, fromBinary, toBinary, type DescMethod, type MessageInitShape } from '@bufbuild/protobuf';
import { decodeParams, decodeResult, encodeParams, encodeResult, findRpc, methodOf, rpcForMethod, rpcNameOf } from './api.ts';
import { PROTOCOL_VERSION } from './constants.ts';
import {
  AgentActivitySchema,
  ExtensionMessageSchema,
  ServerMessageSchema,
  type AgentInfo as AgentInfoMessage,
  type AgentInfoSchema,
  type AgentSession as AgentSessionMessage,
  type AgentSessionSchema,
} from './gen/anybrowser/bridge/v1/bridge_pb.ts';
import { messageToJson } from './mapping.ts';
import {
  extensionToServer,
  serverToExtension,
  type AgentActivity,
  type AgentInfo,
  type AgentSession,
  type ExtensionToServer,
  type ServerToExtension,
} from './messages.ts';

export const JSON_SUBPROTOCOL = 'anybrowser.json';
export const PROTOBUF_SUBPROTOCOL = 'anybrowser.bridge.v1.proto';
export const EXTENSION_SUBPROTOCOLS = [JSON_SUBPROTOCOL, PROTOBUF_SUBPROTOCOL];

export const chooseSubprotocol = (offered: ReadonlySet<string>): string | false =>
  [PROTOBUF_SUBPROTOCOL, JSON_SUBPROTOCOL].find((protocol) => offered.has(protocol)) ?? false;

export type Frame = string | Uint8Array<ArrayBuffer>;

export interface ServerCodec {
  encode(message: ServerToExtension): Frame;
  decode(frame: string | Uint8Array): ExtensionToServer | undefined;
}

export interface UnreadableRequest {
  type: 'unreadable';
  id: string;
  error: string;
}

export interface ExtensionCodec {
  encode(message: ExtensionToServer): Frame;
  decode(frame: string | Uint8Array): ServerToExtension | UnreadableRequest | undefined;
}

export const unknownArgumentsMessage = (method: string) =>
  `This extension does not know every argument or value passed to ${method}, so nothing was done. The extension and the MCP server are different versions; try again without optional arguments.`;

const optional = <T>(read: () => T | undefined): T | undefined => {
  try {
    return read();
  } catch {
    return undefined;
  }
};

const jsonServerCodec: ServerCodec = {
  encode: (message) => JSON.stringify(message),
  decode: (frame) => (typeof frame === 'string' ? optional(() => extensionToServer.parse(JSON.parse(frame))) : undefined),
};

const jsonExtensionCodec: ExtensionCodec = {
  encode: (message) => JSON.stringify(message),
  decode: (frame) => (typeof frame === 'string' ? optional(() => serverToExtension.parse(JSON.parse(frame))) : undefined),
};

const agentInfoInit = ({ client, ...agent }: AgentInfo): MessageInitShape<typeof AgentInfoSchema> => ({ ...agent, ...(client && { client }) });

const agentInfoOf = ({ serverVersion, client, sessionId, startedAt, project }: AgentInfoMessage): AgentInfo => ({
  serverVersion,
  client: client ? { name: client.name, version: client.version } : null,
  ...(sessionId !== undefined && { sessionId }),
  ...(startedAt !== undefined && { startedAt }),
  ...(project && { project: { name: project.name, path: project.path } }),
});

const agentSessionInit = ({ activity, ...agent }: AgentSession): MessageInitShape<typeof AgentSessionSchema> => ({
  agent: agentInfoInit(agent),
  ...(activity && { activity }),
});

const agentSessionOf = ({ agent, activity }: AgentSessionMessage): AgentSession[] =>
  agent ? [{ ...agentInfoOf(agent), ...(activity && { activity: messageToJson(AgentActivitySchema, activity) as unknown as AgentActivity }) }] : [];

const encodeExtensionMessage = (message: MessageInitShape<typeof ExtensionMessageSchema>['message']) =>
  toBinary(ExtensionMessageSchema, create(ExtensionMessageSchema, { message }));
const encodeServerMessage = (message: MessageInitShape<typeof ServerMessageSchema>['message']) =>
  toBinary(ServerMessageSchema, create(ServerMessageSchema, { message }));

class ProtobufServerCodec implements ServerCodec {
  private services: ReadonlySet<string> = new Set();
  private extensionVersion = '';
  private readonly calls = new Map<string, DescMethod>();

  encode(message: ServerToExtension): Frame {
    switch (message.type) {
      case 'pong':
        return encodeServerMessage({ case: 'pong', value: {} });
      case 'agents':
        return encodeServerMessage({ case: 'agents', value: { agents: message.agents.map(agentSessionInit) } });
      case 'request': {
        const { id, method, params, agent } = message;
        const rpc = rpcForMethod(method, this.services);
        if (!rpc) throw new Error(`Unknown method: ${method}`);
        const payload = encodeParams(rpc, params);
        this.calls.set(id, rpc);
        return encodeServerMessage({ case: 'request', value: { id, method: rpcNameOf(rpc), payload, ...(agent && { agent: agentInfoInit(agent) }) } });
      }
    }
  }

  decode(frame: string | Uint8Array): ExtensionToServer | undefined {
    if (typeof frame === 'string') return undefined;
    const message = optional(() => fromBinary(ExtensionMessageSchema, frame).message);
    switch (message?.case) {
      case 'hello': {
        const { extensionVersion, userAgent, browser, instanceId, label, name, services } = message.value;
        this.services = new Set(services);
        this.extensionVersion = extensionVersion;
        return {
          type: 'hello',
          protocolVersion: PROTOCOL_VERSION,
          extensionVersion,
          userAgent,
          browser,
          ...(instanceId !== undefined && { instanceId }),
          ...(label !== undefined && { label }),
          ...(name !== undefined && { name }),
          services,
        };
      }
      case 'response': {
        const { id, outcome } = message.value;
        const rpc = this.calls.get(id);
        this.calls.delete(id);
        if (outcome.case === 'error') return { type: 'response', id, ok: false, error: outcome.value.message };
        if (!rpc || outcome.case === undefined) return undefined;
        const result = optional(() => ({ value: decodeResult(rpc, outcome.value, this.extensionVersion) }));
        if (!result) return { type: 'response', id, ok: false, error: `The browser's answer to ${methodOf(rpcNameOf(rpc))} could not be read.` };
        return { type: 'response', id, ok: true, result: result.value };
      }
      case 'ping':
        return { type: 'ping' };
      case 'reloading':
        return { type: 'reloading' };
      default:
        return undefined;
    }
  }
}

class ProtobufExtensionCodec implements ExtensionCodec {
  private readonly calls = new Map<string, DescMethod>();
  private readonly services: readonly string[];

  constructor(services: readonly string[]) {
    this.services = services;
  }

  encode(message: ExtensionToServer): Frame {
    switch (message.type) {
      case 'ping':
        return encodeExtensionMessage({ case: 'ping', value: {} });
      case 'reloading':
        return encodeExtensionMessage({ case: 'reloading', value: {} });
      case 'hello': {
        const { extensionVersion, userAgent, browser, instanceId, label, name } = message;
        return encodeExtensionMessage({
          case: 'hello',
          value: { extensionVersion, userAgent, browser, instanceId, label, name, services: [...this.services] },
        });
      }
      case 'response': {
        const { id } = message;
        const rpc = this.calls.get(id);
        if (!message.ok) {
          this.calls.delete(id);
          return encodeExtensionMessage({ case: 'response', value: { id, outcome: { case: 'error', value: { message: message.error } } } });
        }
        if (!rpc) throw new Error(`No request ${id} is waiting for an answer.`);
        const payload = encodeResult(rpc, message.result);
        this.calls.delete(id);
        return encodeExtensionMessage({ case: 'response', value: { id, outcome: { case: 'payload', value: payload } } });
      }
    }
  }

  decode(frame: string | Uint8Array): ServerToExtension | UnreadableRequest | undefined {
    if (typeof frame === 'string') return undefined;
    const message = optional(() => fromBinary(ServerMessageSchema, frame).message);
    switch (message?.case) {
      case 'pong':
        return { type: 'pong' };
      case 'agents':
        return { type: 'agents', agents: message.value.agents.flatMap(agentSessionOf) };
      case 'request': {
        const { id, method: rpcName, payload, agent } = message.value;
        const rpc = findRpc(rpcName);
        const params = rpc && optional(() => ({ value: decodeParams(rpc, payload) }));
        if (rpc && !params) return { type: 'unreadable', id, error: unknownArgumentsMessage(methodOf(rpcName)) };
        if (rpc) this.calls.set(id, rpc);
        return { type: 'request', id, method: methodOf(rpcName), params: params?.value, ...(agent && { agent: agentInfoOf(agent) }) };
      }
      default:
        return undefined;
    }
  }
}

export const serverCodec = (subprotocol: string): ServerCodec => (subprotocol === PROTOBUF_SUBPROTOCOL ? new ProtobufServerCodec() : jsonServerCodec);
export const extensionCodec = (subprotocol: string, services: readonly string[]): ExtensionCodec =>
  subprotocol === PROTOBUF_SUBPROTOCOL ? new ProtobufExtensionCodec(services) : jsonExtensionCodec;
