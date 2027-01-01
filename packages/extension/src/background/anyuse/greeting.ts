import { ANYUSE_RELEASE, anyuseChallenge, anyuseSignedText, anyuseWelcome, type AnyuseAuth } from '@anybrowser/protocol';

const GREETING_TIMEOUT_MS = 15_000;
const NONCE_BYTES = 32;

export interface Identity {
  deviceId: string;
  sign(text: string): Promise<string>;
}

export const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

const newNonce = () => base64url(crypto.getRandomValues(new Uint8Array(NONCE_BYTES)));

function nextText(ws: WebSocket, timeoutMs: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(() => reject(new Error('anyuse did not finish its greeting.'))), timeoutMs);
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      ws.removeEventListener('message', received);
      ws.removeEventListener('close', closed);
      settle();
    };
    const received = ({ data }: MessageEvent) =>
      finish(() => {
        try {
          if (typeof data !== 'string') throw new Error('anyuse sent something else than a greeting.');
          resolve(JSON.parse(data));
        } catch (error) {
          reject(error);
        }
      });
    const closed = () => finish(() => reject(new Error('anyuse closed the connection.')));
    ws.addEventListener('message', received);
    ws.addEventListener('close', closed);
  });
}

export async function greet(ws: WebSocket, host: string, identify: () => Promise<Identity>, timeoutMs = GREETING_TIMEOUT_MS): Promise<{ name: string }> {
  const challenge = nextText(ws, timeoutMs);
  const [{ nonce: serverNonce }, { deviceId, sign }] = await Promise.all([challenge.then((text) => anyuseChallenge.parse(text)), identify()]);
  const nonce = newNonce();
  const signature = await sign(anyuseSignedText({ host, deviceId, serverNonce, deviceNonce: nonce }));
  const auth: AnyuseAuth = { type: 'auth', deviceId, nonce, signature, release: ANYUSE_RELEASE };
  const welcome = nextText(ws, timeoutMs);
  ws.send(JSON.stringify(auth));
  return { name: anyuseWelcome.parse(await welcome).name };
}
