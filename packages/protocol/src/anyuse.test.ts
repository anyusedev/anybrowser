import { readFileSync } from 'node:fs';
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ANYUSE_API, ANYUSE_RELEASE, ANYUSE_SERVICES, anyuseChallenge, anyusePairing, anyusePairingOutcome, anyuseSignedText, anyuseWelcome } from './anyuse.ts';
import { servicesFor } from './api.ts';
import { PROTOBUF_SUBPROTOCOL } from './codec.ts';

const example = JSON.parse(readFileSync(new URL('../../../proto/examples/anyuse-greeting.json', import.meta.url), 'utf8'));
const jwk = { kty: 'OKP', crv: 'Ed25519', x: example.publicKey };

describe('the greeting example', () => {
  it('has the text that the extension signs', () => {
    expect(
      anyuseSignedText({ host: example.host.toUpperCase(), deviceId: example.auth.deviceId, serverNonce: example.challenge.nonce, deviceNonce: example.auth.nonce }),
    ).toBe(example.signedText);
  });

  it('has a signature by its key', () => {
    const privateKey = createPrivateKey({ key: { ...jwk, d: example.privateKeySeed }, format: 'jwk' });
    const text = Buffer.from(example.signedText);
    expect(sign(null, text, privateKey).toString('base64url')).toBe(example.auth.signature);
    expect(verify(null, text, createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(example.auth.signature, 'base64url'))).toBe(true);
  });

  it('has messages that the extension understands', () => {
    expect(anyuseChallenge.parse(example.challenge)).toEqual(example.challenge);
    expect(anyuseWelcome.parse(example.welcome)).toEqual(example.welcome);
    expect(example.auth.release).toBe(ANYUSE_RELEASE);
  });
});

describe('messages from the server', () => {
  it.each(['', 'short', `${'a'.repeat(42)}=`, 'a'.repeat(44)])('refuses the nonce %j', (nonce) => {
    expect(anyuseChallenge.safeParse({ type: 'challenge', nonce }).success).toBe(false);
  });

  it('refuses an approval without a device', () => {
    expect(anyusePairingOutcome.safeParse({ status: 'approved', name: 'Work', mcpUrl: 'https://mcp.anyuse.dev/anybrowser' }).success).toBe(false);
  });

  it('ignores fields that it does not know', () => {
    const pairing = { code: 'ABCD-EFGH', secret: 's', url: 'https://app.anyuse.dev/pair?code=ABCD-EFGH', expiresInMs: 600_000, pollEveryMs: 2000 };
    expect(anyusePairing.parse({ ...pairing, later: true })).toEqual(pairing);
  });
});

it('names the protocol like the local connection does', () => {
  expect(PROTOBUF_SUBPROTOCOL).toBe(`${ANYUSE_API}.proto`);
});

it('offers remote agents only services that Chrome has, and never raw debugger commands', () => {
  expect(servicesFor('chrome')).toEqual(expect.arrayContaining([...ANYUSE_SERVICES]));
  expect(ANYUSE_SERVICES).not.toContain('anybrowser.chrome.v1.DebuggerService');
});
