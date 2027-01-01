import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { SERVER_NAME, SERVER_PACKAGE } from '@anybrowser/protocol';
import { BUILT_SERVER_ENTRY } from '../support/harness.ts';

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'anybrowser-e2e-install-'));
  mkdirSync(join(home, '.cursor'));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const install = (...args: string[]) =>
  spawnSync(process.execPath, [BUILT_SERVER_ENTRY, 'install', ...args], {
    encoding: 'utf8',
    env: { PATH: home, HOME: home, USERPROFILE: home },
    timeout: 20_000,
  });

it('adds the server to an agent from the built package', () => {
  const unattended = install();
  expect(unattended.status).toBe(1);
  expect(unattended.stdout).toContain('install cursor');

  expect(install('cursor').status).toBe(0);
  const { mcpServers } = JSON.parse(readFileSync(join(home, '.cursor/mcp.json'), 'utf8'));
  expect(mcpServers).toEqual({ [SERVER_NAME]: { command: 'npx', args: ['-y', `${SERVER_PACKAGE}@latest`] } });
});
