import { join } from 'node:path';
import { parse } from 'smol-toml';
import { describe, expect, it } from 'vitest';
import { claudeCode } from '../claude-code/install.ts';
import { claudeDesktop } from '../claude-desktop/install.ts';
import { codex } from '../codex/install.ts';
import { cursor } from '../cursor/install.ts';
import { launch } from '../launch.ts';
import { vscode } from '../vscode/install.ts';
import { testMachine } from './testMachine.ts';

const entry = { command: 'npx', args: ['-y', '@anyusedev/anybrowser@latest'] };

describe('Claude Code', () => {
  it('is added for every project through its own command', () => {
    const machine = testMachine();
    expect(claudeCode.isFound(machine)).toBe(false);
    const claude = machine.addCommand('claude');
    expect(claudeCode.isFound(machine)).toBe(true);
    expect(claudeCode.install(machine)).toEqual({ status: 'added', where: join(machine.home, '.claude.json') });
    expect(machine.ran).toEqual([[claude, 'mcp', 'add', '--scope', 'user', 'anybrowser', '--', entry.command, ...entry.args]]);
  });

  it('uses the Claude Code that is running the command', () => {
    const machine = testMachine();
    machine.env.CLAUDE_CODE_EXECPATH = '/opt/claude';
    claudeCode.install(machine);
    expect(machine.ran[0]![0]).toBe('/opt/claude');
  });

  it('is left alone when it already has the server', () => {
    const machine = testMachine();
    machine.addCommand('claude');
    machine.write('.claude.json', JSON.stringify({ mcpServers: { 'agent-browser-bridge': { command: 'npx', args: ['-y', 'agent-browser-bridge-mcp@latest'] } } }));
    expect(claudeCode.install(machine)).toEqual({ status: 'present', as: '"agent-browser-bridge"' });
    expect(machine.ran).toEqual([]);
  });

  it('is set up without its command, which the Claude desktop app does not put on the PATH', () => {
    const machine = testMachine();
    const settings = { numStartups: 3, projects: { '/work': { mcpServers: {} } } };
    machine.write('.claude.json', JSON.stringify(settings, null, 2));
    expect(claudeCode.isFound(machine)).toBe(true);
    expect(claudeCode.install(machine)).toEqual({ status: 'added', where: join(machine.home, '.claude.json') });
    expect(JSON.parse(machine.read('.claude.json'))).toEqual({ ...settings, mcpServers: { anybrowser: { type: 'stdio', ...entry } } });
    expect(machine.ran).toEqual([]);
  });

  it('reports what its command said when it fails', () => {
    const machine = testMachine({ run: () => ({ ok: false, output: 'blocked by policy' }) });
    machine.addCommand('claude');
    expect(claudeCode.install(machine)).toEqual({ status: 'failed', reason: 'blocked by policy' });
  });
});

describe('Claude Desktop', () => {
  it.each([
    ['darwin', 'Library/Application Support/Claude'],
    ['linux', '.config/Claude'],
    ['win32', 'AppData/Roaming/Claude'],
    ['win32', 'AppData/Local/Packages/Claude_pzs8sxrjxfjjc/LocalCache/Roaming/Claude'],
  ] as const)('is found on %s in %s', (platform, folder) => {
    const machine = testMachine({ platform });
    expect(claudeDesktop.isFound(machine)).toBe(false);
    machine.folder(folder);
    expect(claudeDesktop.isFound(machine)).toBe(true);
    claudeDesktop.install(machine);
    expect(JSON.parse(machine.read(`${folder}/claude_desktop_config.json`))).toEqual({ mcpServers: { anybrowser: entry } });
  });

  it('is left alone when our extension file is installed', () => {
    const machine = testMachine();
    machine.folder('.config/Claude/Claude Extensions/local.mcpb.anybrowser.anybrowser');
    expect(claudeDesktop.install(machine).status).toBe('present');
    expect(machine.has('.config/Claude/claude_desktop_config.json')).toBe(false);
  });
});

describe('Codex', () => {
  const installInto = (content?: string) => {
    const machine = testMachine();
    machine.folder('.codex');
    if (content !== undefined) machine.write('.codex/config.toml', content);
    return { outcome: codex.install(machine), machine };
  };

  it('is found by its folder or its command', () => {
    const machine = testMachine();
    expect(codex.isFound(machine)).toBe(false);
    machine.addCommand('codex');
    expect(codex.isFound(machine)).toBe(true);
  });

  it('appends to the existing settings', () => {
    const before = 'model = "x" # keep\n\n[mcp_servers.other]\ncommand = "foo"\n';
    const { machine } = installInto(before);
    const text = machine.read('.codex/config.toml');
    expect(text.startsWith(before)).toBe(true);
    expect(parse(text)).toEqual({ model: 'x', mcp_servers: { other: { command: 'foo' }, anybrowser: { ...entry, startup_timeout_sec: 60 } } });
  });

  it('creates a missing config', () => {
    const { machine } = installInto();
    expect(parse(machine.read('.codex/config.toml'))).toHaveProperty('mcp_servers.anybrowser.command', 'npx');
  });

  it.each(['model = ', 'mcp_servers = { other = { command = "foo" } }\n'])('leaves %j alone', (before) => {
    const { outcome, machine } = installInto(before);
    expect(outcome.status).toBe('failed');
    expect(machine.read('.codex/config.toml')).toBe(before);
  });

  it('recognises our server under its former name', () => {
    const { outcome } = installInto('[mcp_servers.agent-browser-bridge]\ncommand = "npx"\nargs = ["-y", "agent-browser-bridge-mcp@latest"]\n');
    expect(outcome).toEqual({ status: 'present', as: '"agent-browser-bridge"' });
  });
});

describe('Cursor', () => {
  it('uses its global config', () => {
    const machine = testMachine();
    expect(cursor.isFound(machine)).toBe(false);
    machine.folder('.cursor');
    expect(cursor.isFound(machine)).toBe(true);
    cursor.install(machine);
    expect(JSON.parse(machine.read('.cursor/mcp.json'))).toEqual({ mcpServers: { anybrowser: launch } });
  });
});

describe('VS Code', () => {
  it('uses the config it shares with Copilot CLI', () => {
    const machine = testMachine({ platform: 'darwin' });
    expect(vscode.isFound(machine)).toBe(false);
    machine.folder('Library/Application Support/Code/User');
    expect(vscode.isFound(machine)).toBe(true);
    vscode.install(machine);
    expect(JSON.parse(machine.read('.copilot/mcp-config.json'))).toEqual({ mcpServers: { anybrowser: { type: 'stdio', ...entry, tools: ['*'] } } });
  });
});
