import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FORMER_PACKAGE, MAIN_PACKAGE, programPackage, stageRelease, TARGETS, type StagedPackage } from '../../packages/server/npm/packages.ts';
import { NO_UPDATE_ARGUMENT } from '../../packages/protocol/src/constants.ts';
import { createSharedServerDir, sharedServerPid, startAgent, type Agent, type BridgeStatus } from '../support/harness.ts';

const SHARED = { AGENT_BROWSER_BRIDGE_SHARED: '1', AGENT_BROWSER_BRIDGE_IDLE_SECONDS: '1' };
const THIS_COMPUTER = TARGETS.filter(({ system, architecture }) => system === process.platform && architecture === process.arch);

let directory: string;
let sharedServerDir: string;
const agents: Agent[] = [];

const pack = ({ directory: source }: StagedPackage) =>
  join(directory, execFileSync('npm', ['pack', source, '--pack-destination', directory, '--silent'], { encoding: 'utf-8' }).trim());

const installed = (name: string) => join(directory, 'node_modules', name);
const isGoProcess = (pid: number | string) => readFileSync(`/proc/${pid}/exe`).includes('Go build');
const isGoProgram = (agent: Agent) => isGoProcess(agent.serverPid()!);
const workersOf = (agent: Agent) => readFileSync(`/proc/${agent.serverPid()}/task/${agent.serverPid()}/children`, 'utf-8').trim().split(' ');

async function start(env: Record<string, string>, name = MAIN_PACKAGE, args: string[] = []): Promise<Agent> {
  const agent = await startAgent('e2e-package', '0.0.0', { entry: join(installed(name), 'dist/index.js'), args, env: { AGENT_BROWSER_BRIDGE_DIR: sharedServerDir, ...env } });
  agents.push(agent);
  return agent;
}

beforeAll(() => {
  sharedServerDir = createSharedServerDir();
  directory = mkdtempSync(join(tmpdir(), 'anybrowser-e2e-package-'));
  const { programs, entries } = stageRelease(join(directory, 'staged'), THIS_COMPUTER);
  const archives = [...programs, ...entries].map(pack);
  execFileSync('npm', ['install', '--prefix', directory, '--no-audit', '--no-fund', '--prefer-offline', ...archives], { stdio: ['ignore', 'ignore', 'inherit'] });
}, 180_000);

afterAll(async () => {
  for (const agent of agents) await agent.close().catch(() => {});
  for (const path of [directory, sharedServerDir]) if (path) rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

describe('the packages a release puts on npm', () => {
  it.each([MAIN_PACKAGE, FORMER_PACKAGE])('start the Go program from %s when sharing is on', async (name) => {
    const agent = await start(SHARED, name);
    expect(isGoProgram(agent)).toBe(true);
    expect((await agent.call<BridgeStatus>('browser_status')).state).toBeDefined();
  });

  it('give two agents one server', async () => {
    const first = await start(SHARED);
    const pid = await sharedServerPid();
    const second = await start(SHARED);
    expect(await sharedServerPid()).toBe(pid);
    expect([first.serverPid(), second.serverPid()]).not.toContain(pid);
  });

  it('start the Go program for a launcher that updates to them', async () => {
    const agent = await start({ ...SHARED, AGENT_BROWSER_BRIDGE_WORKER: '1', AGENT_BROWSER_BRIDGE_WORKER_REASON: 'update', AGENT_BROWSER_BRIDGE_SESSION_ID: 'kept' });
    expect(isGoProgram(agent)).toBe(true);
  });

  it('start the Node.js server when sharing is off', async () => {
    const agent = await start({});
    expect(isGoProgram(agent)).toBe(false);
    expect((await agent.call<BridgeStatus>('browser_status')).state).toBeDefined();
  });

  it('start the Node.js server when updates are off, because the shared server updates itself', async () => {
    const agent = await start(SHARED, MAIN_PACKAGE, [NO_UPDATE_ARGUMENT]);
    expect((await agent.call<BridgeStatus>('browser_status')).state).toBeDefined();
    expect([agent.serverPid()!, ...workersOf(agent)].map(isGoProcess)).toEqual([false, false]);
  });

  it('run the install command when sharing is on', () => {
    const home = join(directory, 'home');
    mkdirSync(join(home, '.cursor'), { recursive: true });
    const run = spawnSync(process.execPath, [join(installed(MAIN_PACKAGE), 'dist/index.js'), 'install', 'cursor'], {
      encoding: 'utf-8',
      env: { ...SHARED, PATH: home, HOME: home, USERPROFILE: home },
      timeout: 20_000,
    });
    expect(run.status).toBe(0);
    expect(readFileSync(join(home, '.cursor/mcp.json'), 'utf-8')).toContain(MAIN_PACKAGE);
  });

  it('start the Node.js server when npm did not install the program', async () => {
    const program = installed(programPackage(THIS_COMPUTER[0]!));
    renameSync(program, `${program}-away`);
    try {
      const agent = await start(SHARED);
      expect(isGoProgram(agent)).toBe(false);
      expect((await agent.call<BridgeStatus>('browser_status')).state).toBeDefined();
    } finally {
      renameSync(`${program}-away`, program);
    }
  });
});
