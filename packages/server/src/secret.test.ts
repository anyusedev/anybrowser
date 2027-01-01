import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ExtensionBridge } from './bridge.ts';
import { isProof, loadSecret, proofOf } from './secret.ts';

const parent = mkdtempSync(join(tmpdir(), 'anybrowser-secret-'));
const directory = join(parent, 'new');
afterAll(() => rmSync(parent, { recursive: true, force: true }));

describe('the secret that one user\'s servers share', () => {
  it('is made once and then read', () => {
    const secret = loadSecret(directory);
    expect(secret.length).toBeGreaterThanOrEqual(32);
    expect(loadSecret(directory)).toBe(secret);
    expect(readdirSync(directory)).toEqual(['secret']);
  });

  it.skipIf(process.platform === 'win32')('is readable by this user only', () => {
    loadSecret(directory);
    expect(statSync(join(directory, 'secret')).mode & 0o777).toBe(0o600);
    expect(statSync(directory).mode & 0o777).toBe(0o700);
  });

  it('proves itself as the Go server does, for one port and one challenge', () => {
    const proof = proofOf('secret', 17373, 'challenge');
    expect(proof).toBe('de41b4749822d548e27ad741ca2ea4cd9aaf710ddf0aab38118109b8d6bbcf1b');
    expect(isProof(proof, 'secret', 17373, 'challenge')).toBe(true);
    expect(isProof(proof, 'secret', 17374, 'challenge')).toBe(false);
    expect(isProof(proof, 'secret', 17373, 'another')).toBe(false);
    expect(isProof('short', 'secret', 17373, 'challenge')).toBe(false);
  });
});

describe('a session that joins another one', () => {
  it.each([
    { joining: 'ours', noted: false },
    { joining: 'theirs', noted: true },
    { joining: undefined, noted: true },
  ])('with the secret $joining is noted: $noted', async ({ joining, noted }) => {
    const log: string[] = [];
    const host = new ExtensionBridge({ port: 0, secret: 'ours', log: (line) => log.push(line) });
    const port = await host.start();
    const session = new ExtensionBridge({ port, ...(joining && { secret: joining }), agentInfo: () => ({ serverVersion: '1.0.0', client: null, sessionId: 'joined' }) });
    try {
      await session.start();
      await expect(session.request('chrome', 'tabs.list', {})).rejects.toThrow('not connected');
      expect(log.some((line) => line.includes('did not prove'))).toBe(noted);
    } finally {
      await session.stop();
      await host.stop();
    }
  });
});
