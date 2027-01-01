import {
  ANYUSE_API,
  ANYUSE_MAX_NAME_LENGTH,
  ANYUSE_PAIR_PATH,
  ANYUSE_PAIR_POLL_PATH,
  anyusePairing,
  anyusePairingOutcome,
  type AnyusePairing,
  type AnyusePairingOutcome,
  type AnyusePairRequest,
} from '@anybrowser/protocol';

const PLATFORMS: Record<string, string> = { mac: 'darwin', win: 'win32', linux: 'linux', cros: 'cros' };

export const platformName = (os: string) => PLATFORMS[os] ?? 'unknown';

export interface PairingDeps {
  url: string;
  fetch: typeof fetch;
}

async function post({ url, fetch }: PairingDeps, path: string, body: object): Promise<unknown> {
  const response = await fetch(new URL(path, url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'omit',
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`anyuse answered with ${response.status}.`);
  return response.json();
}

export async function startPairing(deps: PairingDeps, device: { publicKey: string; name: string; platform: string }): Promise<AnyusePairing> {
  const request: AnyusePairRequest = { ...device, name: [...device.name].slice(0, ANYUSE_MAX_NAME_LENGTH).join(''), kind: 'browser', api: ANYUSE_API };
  const pairing = anyusePairing.parse(await post(deps, ANYUSE_PAIR_PATH, request));
  if (new URL(pairing.url).protocol !== new URL(deps.url).protocol) throw new Error('anyuse answered with an unsafe address.');
  return pairing;
}

export const pairingOutcome = async (deps: PairingDeps, secret: string): Promise<AnyusePairingOutcome> =>
  anyusePairingOutcome.parse(await post(deps, ANYUSE_PAIR_POLL_PATH, { secret }));
