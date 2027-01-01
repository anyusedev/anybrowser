import { createPublicKey, randomBytes, verify } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { create, fromBinary, toBinary } from '@bufbuild/protobuf';
import { WebSocketServer, type WebSocket as ServerSocket } from 'ws';
import { anyuseSignedText, PROTOBUF_SUBPROTOCOL } from '@anybrowser/protocol';
import { decodeResult, encodeParams, findRpc } from '../../../protocol/src/api.ts';
import { ExtensionMessageSchema, ServerMessageSchema, type Hello } from '../../../protocol/src/gen/anybrowser/bridge/v1/bridge_pb.ts';

export const FAKE_MCP_URL = 'https://mcp.anyuse.dev/anybrowser';
const SECRET = 'au_pair_test';
const CODE = 'ABCD-EFGH';

type Outcome = 'waiting' | 'denied' | 'expired' | 'approved';

interface Device {
  deviceId: string;
  publicKey: string;
  name: string;
}

export interface BrowserLink {
  socket: ServerSocket;
  hello: Hello;
  pings: number;
  call(rpcName: string, params?: unknown): Promise<unknown>;
}

export interface FakeAnyuse {
  url: string;
  pairRequests: Record<string, unknown>[];
  origins: Set<string>;
  links: BrowserLink[];
  closeCodes: number[];
  rejectedSignatures: number;
  outcome: Outcome;
  silent: boolean;
  refuseWith?: number;
  nextLink(): Promise<BrowserLink>;
  close(): Promise<void>;
}

async function bodyOf(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
}

export async function startFakeAnyuse(pollEveryMs = 10): Promise<FakeAnyuse> {
  let device: Device | undefined;
  let waiting: ((link: BrowserLink) => void)[] = [];
  const allowOrigin = (request: IncomingMessage, response: ServerResponse) => {
    const origin = request.headers.origin ?? '';
    if (!origin.startsWith('chrome-extension://')) return;
    fake.origins.add(origin);
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Access-Control-Allow-Methods', 'POST');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  };

  const http = createServer(async (request, response) => {
    allowOrigin(request, response);
    if (request.method === 'OPTIONS') return void response.writeHead(204).end();
    const answer = (body: object) => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    if (request.method === 'GET') return void response.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Approve this browser</title>');
    const body = await bodyOf(request);
    if (request.url === '/connect/pair') {
      fake.pairRequests.push(body);
      device = { deviceId: randomBytes(16).toString('base64url'), publicKey: String(body.publicKey), name: String(body.name) };
      return void answer({ code: CODE, secret: SECRET, url: `${fake.url}/pair?code=${CODE}`, expiresInMs: 600_000, pollEveryMs });
    }
    if (fake.outcome !== 'approved' || body.secret !== SECRET) return void answer({ status: fake.outcome });
    return void answer({ status: 'approved', deviceId: device!.deviceId, name: device!.name, mcpUrl: FAKE_MCP_URL });
  });

  const sockets = new WebSocketServer({ server: http, path: '/connect', handleProtocols: (offered) => (offered.has(PROTOBUF_SUBPROTOCOL) ? PROTOBUF_SUBPROTOCOL : false) });

  const serve = (socket: ServerSocket, hello: Hello): BrowserLink => {
    const calls = new Map<string, { rpcName: string; resolve: (value: unknown) => void; reject: (error: Error) => void }>();
    let nextId = 0;
    const link: BrowserLink = {
      socket,
      hello,
      pings: 0,
      call: (rpcName, params = {}) =>
        new Promise((resolve, reject) => {
          const id = String(++nextId);
          calls.set(id, { rpcName, resolve, reject });
          const agent = { serverVersion: 'anyuse', client: { name: 'Claude', version: '' }, sessionId: 'grant-1' };
          const request = { id, method: rpcName, payload: encodeParams(findRpc(rpcName)!, params), agent };
          socket.send(toBinary(ServerMessageSchema, create(ServerMessageSchema, { message: { case: 'request', value: request } })));
        }),
    };
    socket.on('message', (data) => {
      const { message } = fromBinary(ExtensionMessageSchema, new Uint8Array(data as Buffer));
      if (message.case === 'ping') {
        link.pings++;
        if (!fake.silent) socket.send(toBinary(ServerMessageSchema, create(ServerMessageSchema, { message: { case: 'pong', value: {} } })));
      }
      if (message.case !== 'response') return;
      const { id, outcome } = message.value;
      const call = calls.get(id)!;
      calls.delete(id);
      if (outcome.case === 'payload') call.resolve(decodeResult(findRpc(call.rpcName)!, outcome.value, hello.extensionVersion));
      else call.reject(new Error(outcome.value?.message));
    });
    return link;
  };

  const isSigned = ({ deviceId, nonce, signature }: Record<string, string>, serverNonce: string) => {
    if (!device || deviceId !== device.deviceId) return false;
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: device.publicKey }, format: 'jwk' });
    const text = anyuseSignedText({ host: new URL(fake.url).host, deviceId, serverNonce, deviceNonce: nonce! });
    return verify(null, Buffer.from(text), key, Buffer.from(signature!, 'base64url'));
  };

  sockets.on('connection', (socket) => {
    const nonce = randomBytes(32).toString('base64url');
    socket.on('close', (code) => fake.closeCodes.push(code));
    socket.send(JSON.stringify({ type: 'challenge', nonce }));
    socket.once('message', (raw) => {
      const auth = JSON.parse(raw.toString()) as Record<string, string>;
      if (!isSigned(auth, nonce)) {
        fake.rejectedSignatures++;
        return socket.close(4003, 'This browser is not paired.');
      }
      if (fake.refuseWith) return socket.close(fake.refuseWith, 'Refused.');
      socket.once('message', (first) => {
        const { message } = fromBinary(ExtensionMessageSchema, new Uint8Array(first as Buffer));
        if (message.case !== 'hello') return socket.close(1008, 'Expected Hello.');
        const link = serve(socket, message.value);
        fake.links.push(link);
        waiting.splice(0).forEach((resolve) => resolve(link));
      });
      socket.send(JSON.stringify({ type: 'welcome', name: device!.name }));
    });
  });

  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const fake: FakeAnyuse = {
    url: `http://127.0.0.1:${(http.address() as AddressInfo).port}`,
    pairRequests: [],
    origins: new Set(),
    links: [],
    closeCodes: [],
    rejectedSignatures: 0,
    outcome: 'waiting',
    silent: false,
    nextLink: () => new Promise((resolve) => waiting.push(resolve)),
    async close() {
      waiting = [];
      sockets.clients.forEach((socket) => socket.terminate());
      http.closeAllConnections();
      await new Promise((resolve) => http.close(resolve));
    },
  };
  return fake;
}
