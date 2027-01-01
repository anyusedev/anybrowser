import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { agents, runInstall } from './command.ts';
import { testMachine, type TestMachine } from './testMachine.ts';

const machineWithTwoAgents = () => {
  const machine = testMachine();
  machine.folder('.codex');
  machine.folder('.cursor');
  return machine;
};

async function run(machine: TestMachine, args: string[], answers?: (string | undefined)[]) {
  const printed: string[] = [];
  const code = await runInstall(args, machine, {
    print: (text) => printed.push(text),
    ask: answers && (async () => answers.shift()),
  });
  const setUp = ['.codex/config.toml', '.cursor/mcp.json'].filter((path) => machine.has(path));
  return { code, output: printed.join('\n'), setUp };
}

describe('install command', () => {
  it('has a folder for every agent', () => {
    const folders = readdirSync(join(import.meta.dirname, '..'));
    expect(folders).toEqual(expect.arrayContaining(agents.map(({ id }) => id)));
  });

  it('sets up only the agents that are named', async () => {
    const { code, setUp, output } = await run(machineWithTwoAgents(), ['cursor']);
    expect(code).toBe(0);
    expect(setUp).toEqual(['.cursor/mcp.json']);
    expect(output).toContain('chromewebstore.google.com');
  });

  it('sets up every agent it finds with --all', async () => {
    const { code, setUp } = await run(machineWithTwoAgents(), ['--all']);
    expect(code).toBe(0);
    expect(setUp).toHaveLength(2);
  });

  it('changes nothing and says what to run when nobody can answer', async () => {
    const { code, setUp, output } = await run(machineWithTwoAgents(), []);
    expect(code).toBe(1);
    expect(setUp).toEqual([]);
    expect(output).toContain('npx -y @anyusedev/anybrowser@latest install codex');
    expect(output).toContain('cursor');
    expect(output).not.toContain('claude-desktop');
  });

  it.each([
    ['', ['.codex/config.toml', '.cursor/mcp.json']],
    ['2', ['.cursor/mcp.json']],
    ['codex', ['.codex/config.toml']],
    ['1, 2', ['.codex/config.toml', '.cursor/mcp.json']],
  ])('sets up what the person picks with %j', async (answer, expected) => {
    expect(await run(machineWithTwoAgents(), [], [answer])).toMatchObject({ code: 0, setUp: expected });
  });

  it('asks again after an answer it does not understand', async () => {
    expect(await run(machineWithTwoAgents(), [], ['7', '1'])).toMatchObject({ code: 0, setUp: ['.codex/config.toml'] });
  });

  it('changes nothing when the person closes the prompt', async () => {
    expect(await run(machineWithTwoAgents(), [], [undefined])).toMatchObject({ code: 1, setUp: [] });
  });

  it('changes nothing when one of the names is unknown', async () => {
    const { code, setUp, output } = await run(machineWithTwoAgents(), ['cursor', 'bogus']);
    expect(code).toBe(1);
    expect(setUp).toEqual([]);
    expect(output).toContain('bogus');
  });

  it('carries on after one agent fails, and shows how to add it by hand', async () => {
    const machine = machineWithTwoAgents();
    machine.write('.codex/config.toml', 'model = ');
    const { code, output } = await run(machine, ['--all']);
    expect(code).toBe(1);
    expect(output).toContain('✗ Codex');
    expect(output).toContain('To set up Codex by hand');
    expect(output).toContain('[mcp_servers.anybrowser]');
    expect(machine.has('.cursor/mcp.json')).toBe(true);
  });

  it('says so when it finds no agents', async () => {
    expect((await run(testMachine(), ['--all'])).code).toBe(1);
  });

  it('explains itself with --help', async () => {
    const { code, setUp, output } = await run(machineWithTwoAgents(), ['--help']);
    expect(code).toBe(0);
    expect(setUp).toEqual([]);
    for (const { id } of agents) expect(output).toContain(id);
  });
});
