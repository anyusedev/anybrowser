import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launch } from '../../integrations/launch.ts';
import { BUILT_SERVER_ENTRY, sleep, startHarness, testBridge, type Harness } from '../support/harness.ts';
import { startModelServer, type ModelServer } from '../support/modelServer.ts';
import { listTabs, realAgents, type RealAgent } from './agents.ts';

const AGENT_TIMEOUT_MS = 60_000;

let harness: Harness;
let model: ModelServer;
let folder: string;
let tabUrl: string;

function write(path: string, content: string, mode = 0o600) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, { mode });
}

function npxThatStartsThisCheckout(port: number) {
  const npx = join(folder, 'bin/npx');
  write(
    npx,
    `#!/bin/sh
if [ "$*" != "${launch.args.join(' ')}" ]; then
  echo "Unexpected: npx $*" >&2
  exit 1
fi
AGENT_BROWSER_BRIDGE_PORT=${port} exec '${process.execPath}' '${BUILT_SERVER_ENTRY}'
`,
  );
  chmodSync(npx, 0o755);
}

function homeFor({ id, command, settings, env }: RealAgent) {
  const home = join(folder, id);
  const url = model.urlFor(id);
  mkdirSync(join(home, 'project'), { recursive: true });
  for (const [path, content] of Object.entries(settings?.(url) ?? {})) write(join(home, path), content);
  const path = [join(folder, 'bin'), dirname(command), process.env.PATH].join(delimiter);
  return { home, env: { HOME: home, PATH: path, LANG: 'C.UTF-8', TERM: 'dumb', CI: '1', ...env?.(url) } };
}

function withDescendants(pid: number): number[] {
  const { stdout } = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' });
  const processes = stdout.trim().split('\n').map((line) => line.trim().split(/\s+/).map(Number) as [number, number]);
  const found = [pid];
  for (const parent of found) found.push(...processes.filter(([, ppid]) => ppid === parent).map(([child]) => child));
  return found;
}

function stop(pid: number) {
  try {
    process.kill(pid, 'SIGKILL');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}

async function runUntil(goal: Promise<void>, { command, args }: RealAgent, cwd: string, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  const agent = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  agent.stdout.on('data', (data) => (output += data));
  agent.stderr.on('data', (data) => (output += data));
  const exited = once(agent, 'exit').then(([code]) => `${output}\nIt exited with ${code}.`);
  const tooSlow = sleep(AGENT_TIMEOUT_MS).then(() => `${output}\nIt was still running after ${AGENT_TIMEOUT_MS} ms.`);
  try {
    return await Promise.race([goal.then(() => undefined), exited, tooSlow]);
  } finally {
    if (agent.pid) withDescendants(agent.pid).forEach(stop);
    await exited;
  }
}

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'anybrowser-e2e-agents-'));
  harness = await startHarness();
  model = await startModelServer();
  npxThatStartsThisCheckout((await testBridge()).port);
  tabUrl = (await harness.openFixture('second.html')).url;
});

afterAll(async () => {
  await model?.close();
  await harness?.close();
  if (folder) rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

describe('after the install command', () => {
  it.concurrent.each(realAgents)('$id lists the tabs of a real browser', { timeout: AGENT_TIMEOUT_MS + 20_000 }, async (agent) => {
    const { home, env } = homeFor(agent);
    model.expectCalls(agent.id, agent.calls ?? listTabs);

    const installed = spawnSync(process.execPath, [BUILT_SERVER_ENTRY, 'install', agent.id], { encoding: 'utf8', env });
    expect(installed.stdout + installed.stderr).toContain('added to');

    const gaveUp = await runUntil(model.received(agent.id, tabUrl), agent, join(home, 'project'), env);
    expect(gaveUp, `${agent.id} did not pass the tab list to its model`).toBeUndefined();
  });
});
