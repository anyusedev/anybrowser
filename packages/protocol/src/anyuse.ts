import { z } from 'zod';

export const ANYUSE_URL = 'https://api.anyuse.dev';
export const ANYUSE_CONNECT_PATH = '/connect';
export const ANYUSE_PAIR_PATH = '/connect/pair';
export const ANYUSE_PAIR_POLL_PATH = '/connect/pair/poll';

export const ANYUSE_API = 'anybrowser.bridge.v1';
export const ANYUSE_RELEASE = 1;

export const ANYUSE_CLOSE = { removed: 4003, replaced: 4009, outdated: 4010, turnedOff: 4020 } as const;

export const ANYUSE_SILENCE_LIMIT_MS = 70_000;
export const ANYUSE_MAX_MESSAGE_BYTES = 16 * 1024 * 1024;
export const ANYUSE_MAX_NAME_LENGTH = 60;

export const ANYUSE_SERVICES: readonly string[] = ['anybrowser.browser.v1.TabsService', 'anybrowser.browser.v1.PageService'];

const nonce = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const anyuseChallenge = z.object({ type: z.literal('challenge'), nonce });
export const anyuseWelcome = z.object({ type: z.literal('welcome'), name: z.string() });

export interface AnyuseAuth {
  type: 'auth';
  deviceId: string;
  nonce: string;
  signature: string;
  release: number;
}

export interface AnyusePairRequest {
  publicKey: string;
  name: string;
  platform: string;
  kind: 'browser';
  api: typeof ANYUSE_API;
}

export const anyusePairing = z.object({
  code: z.string().min(1),
  secret: z.string().min(1),
  url: z.string(),
  expiresInMs: z.number().positive(),
  pollEveryMs: z.number().positive(),
});
export type AnyusePairing = z.infer<typeof anyusePairing>;

export const anyusePairingOutcome = z.discriminatedUnion('status', [
  z.object({ status: z.literal('waiting') }),
  z.object({ status: z.literal('denied') }),
  z.object({ status: z.literal('expired') }),
  z.object({ status: z.literal('approved'), deviceId: z.string().min(1), name: z.string(), mcpUrl: z.string() }),
]);
export type AnyusePairingOutcome = z.infer<typeof anyusePairingOutcome>;

export interface AnyuseSignedFields {
  host: string;
  deviceId: string;
  serverNonce: string;
  deviceNonce: string;
}

export const anyuseSignedText = ({ host, deviceId, serverNonce, deviceNonce }: AnyuseSignedFields): string =>
  ['anyuse/connect/v1', host.toLowerCase(), deviceId, serverNonce, deviceNonce].join('\n');
