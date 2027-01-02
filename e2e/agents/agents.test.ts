import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pluginServers from '../../integrations/agent-plugin/anybrowser/mcp.json' with { type: 'json' };
import { launch } from '../../integrations/launch.ts';
import { BUILT_SERVER_ENTRY, sleep, startHarness, testBridge, type Harness } from '../support/harness.ts';
import { startModelServer, type ModelServer } from '../support/modelServer.ts';
import { listTabs, realAgents, type OwnCheck, type RealAgent } from './agents.ts';

const AGENT_TIMEOUT_MS = 60_000;
const CHECK_OPTIONS = { timeout: 2 * AGENT_TIMEOUT_MS + 20_000 };

const pluginServer = pluginServers.mcpServers.anybrowser;
const talkingAgents = realAgents.flatMap(({ args, ...agent }) => (args ? [{ ...agent, args }] : []));
const pluginAgents = talkingAgents.flatMap(({ installPlugin, ...agent }) => (installPlugin ? [{ ...agent, installPlugin }] : []));
const checkedAgents = realAgents.flatMap(({ check, ...agent }) => (check ? [{ ...agent, check, checkCommand: check.args.join(' ') }] : []));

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
case "$*" in
  "${launch.args.join(' ')}" | "${pluginServer.args.join(' ')}") ;;
  *)
    echo "Unexpected: npx $*" >&2
    exit 1
    ;;
esac
shift 2
AGENT_BROWSER_BRIDGE_PORT=${port} exec '${process.execPath}' '${BUILT_SERVER_ENTRY}' "$@"
`,
  );
  chmodSync(npx, 0o755);
}

function npxThatFails() {
  const npx = join(folder, 'broken-bin/npx');
  write(npx, '#!/bin/sh\nexit 1\n');
  chmodSync(npx, 0o755);
}

const pathStartingWith = (npxFolder: string, command: string) => [join(folder, npxFolder), dirname(command), process.env.PATH].join(delimiter);

function homeFor({ id, command, settings, env }: RealAgent, name = id, modelId = id) {
  const home = join(folder, name);
  const project = join(home, 'project');
  const url = model.urlFor(modelId);
  mkdirSync(project, { recursive: true });
  for (const [path, content] of Object.entries(settings?.(url, project) ?? {})) write(join(home, path), content);
  const path = pathStartingWith('bin', command);
  return { project, env: { HOME: home, PATH: path, LANG: 'C.UTF-8', TERM: 'dumb', CI: '1', ...env?.(url) } };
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

function install(id: string, env: NodeJS.ProcessEnv) {
  const installed = spawnSync(process.execPath, [BUILT_SERVER_ENTRY, 'install', id], { encoding: 'utf8', env });
  expect(installed.stdout + installed.stderr).toContain('added to');
}

async function runUntil(goal: Promise<void>, command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  const log = join(cwd, '../output.txt');
  const output = openSync(log, 'w');
  const agent = spawn(command, args, { cwd, env, stdio: ['ignore', output, output] });
  closeSync(output);
  const printed = () => readFileSync(log, 'utf8');
  const exited = once(agent, 'exit').then(([code]) => `${printed()}\nIt exited with ${code}.`);
  const tooSlow = sleep(AGENT_TIMEOUT_MS).then(() => `${printed()}\nIt was still running after ${AGENT_TIMEOUT_MS} ms.`);
  try {
    return await Promise.race([goal.then(() => undefined), exited, tooSlow]);
  } finally {
    if (agent.pid) withDescendants(agent.pid).forEach(stop);
    await exited;
  }
}

const NEVER = new Promise<void>(() => {});

function ownCheckOf(agent: RealAgent & { check: OwnCheck }) {
  const { project, env } = homeFor(agent, `${agent.id}-check`);
  const run = async (changes: NodeJS.ProcessEnv = {}) =>
    stripVTControlCharacters((await runUntil(NEVER, agent.command, agent.check.args, project, { ...env, ...changes })) ?? '');
  return { run, env };
}

beforeAll(async () => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'anybrowser-e2e-agents-')));
  harness = await startHarness();
  model = await startModelServer();
  npxThatStartsThisCheckout((await testBridge()).port);
  npxThatFails();
  tabUrl = (await harness.openFixture('second.html')).url;
});

afterAll(async () => {
  await model?.close();
  await harness?.close();
  if (folder) rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

describe('after the install command', () => {
  it.concurrent.each(talkingAgents)('$id lists the tabs of a real browser', { timeout: AGENT_TIMEOUT_MS + 20_000 }, async (agent) => {
    const { project, env } = homeFor(agent);
    model.expectCalls(agent.id, agent.calls ?? listTabs);
    install(agent.id, env);

    const gaveUp = await runUntil(model.received(agent.id, tabUrl), agent.command, agent.args, project, env);
    expect(gaveUp, `${agent.id} did not pass the tab list to its model`).toBeUndefined();
  });

  it.concurrent.each(checkedAgents.filter(({ check }) => check.startsServer))('$id starts the server in its own $checkCommand', CHECK_OPTIONS, async (agent) => {
    const { run, env } = ownCheckOf(agent);
    install(agent.id, env);
    expect(await run()).toMatch(agent.check.success);
    expect(await run({ PATH: pathStartingWith('broken-bin', agent.command) }), 'with a server that does not start').not.toMatch(agent.check.success);
  });

  it.concurrent.each(checkedAgents.filter(({ check }) => !check.startsServer))('$id finds the server in its own $checkCommand', CHECK_OPTIONS, async (agent) => {
    const { run, env } = ownCheckOf(agent);
    expect(await run(), 'before the install command').not.toMatch(agent.check.success);
    install(agent.id, env);
    expect(await run()).toMatch(agent.check.success);
  });
});

describe('after installing the shared plugin', () => {
  it.concurrent.each(pluginAgents)('$id lists the tabs of a real browser', { timeout: 2 * AGENT_TIMEOUT_MS + 20_000 }, async (agent) => {
    const modelId = `${agent.id}-plugin`;
    const { project, env } = homeFor(agent, modelId, modelId);
    model.expectCalls(modelId, agent.calls ?? listTabs);
    const installed = await runUntil(NEVER, agent.command, agent.installPlugin, project, env);
    expect(installed).toContain('It exited with 0.');

    const gaveUp = await runUntil(model.received(modelId, tabUrl), agent.command, agent.args, project, env);
    expect(gaveUp, `${agent.id} did not pass the tab list to its model`).toBeUndefined();
  });
});
