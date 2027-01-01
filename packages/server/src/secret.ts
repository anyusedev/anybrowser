import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const CHALLENGE_HEADER = 'x-anybrowser-challenge';
const SECRET_FILE = 'secret';

export const sharedDirectory = () => process.env.AGENT_BROWSER_BRIDGE_DIR || join(homedir(), '.anybrowser');

function createSecret(directory: string, path: string) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);
  const draft = join(directory, `${SECRET_FILE}-${randomBytes(8).toString('hex')}`);
  writeFileSync(draft, randomBytes(32).toString('hex'), { mode: 0o600 });
  try {
    linkSync(draft, path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  } finally {
    rmSync(draft, { force: true });
  }
}

export function loadSecret(directory = sharedDirectory()): string {
  const path = join(directory, SECRET_FILE);
  try {
    return readFileSync(path, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    createSecret(directory, path);
    return readFileSync(path, 'utf-8');
  }
}

export const newChallenge = () => randomBytes(32).toString('hex');

export const proofOf = (secret: string, port: number, challenge: string) => createHmac('sha256', secret).update(`${port}:${challenge}`).digest('hex');

export function isProof(proof: string, secret: string, port: number, challenge: string): boolean {
  const expected = Buffer.from(proofOf(secret, port, challenge));
  const given = Buffer.from(proof);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
