import { expect, it } from 'vitest';
import { platformName, startPairing } from './pairing.ts';

it.each([
  ['mac', 'darwin'],
  ['win', 'win32'],
  ['linux', 'linux'],
  ['cros', 'cros'],
  ['openbsd', 'unknown'],
])('calls the platform %s %s', (os, name) => {
  expect(platformName(os)).toBe(name);
});

it('sends no cookies, follows no redirect, and shortens a long name without cutting a character in half', async () => {
  const requests: [URL, RequestInit][] = [];
  const answer = { code: 'ABCD-EFGH', secret: 's', url: 'https://app.anyuse.dev/pair?code=ABCD-EFGH', expiresInMs: 1, pollEveryMs: 1 };
  const fakeFetch = (async (url: URL, init: RequestInit) => {
    requests.push([url, init]);
    return Response.json(answer);
  }) as unknown as typeof fetch;
  await startPairing({ url: 'https://api.anyuse.dev', fetch: fakeFetch }, { publicKey: 'k', name: '😀'.repeat(70), platform: 'linux' });
  const [url, init] = requests[0]!;
  expect(url.href).toBe('https://api.anyuse.dev/connect/pair');
  expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error' });
  expect(JSON.parse(String(init.body)).name).toBe('😀'.repeat(60));
});
