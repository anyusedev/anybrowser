import { join } from 'node:path';
import { parse } from 'smol-toml';
import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vitest';
import { claudeCode } from '../claude-code/install.ts';
import { claudeDesktop } from '../claude-desktop/install.ts';
import { codex } from '../codex/install.ts';
import { cursor } from '../cursor/install.ts';
import { launch } from '../launch.ts';
import { agents } from './command.ts';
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
  const installInto = (content: string) => {
    const machine = testMachine();
    machine.write('.codex/config.toml', content);
    return { outcome: codex.install(machine), machine };
  };

  it('is found by its folder or its command', () => {
    const machine = testMachine();
    expect(codex.isFound(machine)).toBe(false);
    machine.addCommand('codex');
    expect(codex.isFound(machine)).toBe(true);
  });

  it('gets enough time to start while npx downloads the server', () => {
    const { machine } = installInto('model = "x"\n');
    expect(parse(machine.read('.codex/config.toml'))).toEqual({ model: 'x', mcp_servers: { anybrowser: { ...entry, startup_timeout_sec: 60 } } });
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

describe.each([
  { id: 'pi', command: 'pi', file: '.pi/agent/mcp.json', moved: { PI_CODING_AGENT_DIR: 'mcp.json' } },
  { id: 'qwen', command: 'qwen', file: '.qwen/settings.json', moved: { QWEN_HOME: 'settings.json' } },
  { id: 'kimi', command: 'kimi', file: '.kimi-code/mcp.json', moved: { KIMI_CODE_HOME: 'mcp.json' } },
  { id: 'gemini-cli', command: 'gemini', file: '.gemini/settings.json', moved: { GEMINI_CLI_HOME: '.gemini/settings.json' } },
  { id: 'antigravity', command: 'agy', file: '.gemini/config/mcp_config.json', moved: {} },
  {
    id: 'cline',
    command: 'cline',
    file: '.cline/data/settings/cline_mcp_settings.json',
    moved: { CLINE_DIR: 'data/settings/cline_mcp_settings.json', CLINE_DATA_DIR: 'settings/cline_mcp_settings.json', CLINE_MCP_SETTINGS_PATH: '' },
  },
  {
    id: 'openclaw',
    command: 'openclaw',
    file: '.openclaw/openclaw.json',
    settings: { mcp: { servers: { anybrowser: { ...entry, connectionTimeoutMs: 60_000 } } } },
    moved: { OPENCLAW_HOME: '.openclaw/openclaw.json', OPENCLAW_STATE_DIR: 'openclaw.json', OPENCLAW_CONFIG_PATH: '' },
  },
  {
    id: 'hermes',
    command: 'hermes',
    file: '.hermes/config.yaml',
    settings: { mcp_servers: { anybrowser: { ...entry, enabled: true } } },
    moved: { HERMES_HOME: 'config.yaml' },
  },
  ...['opencode', 'kilo'].map((id) => ({
    id,
    command: id,
    file: `.config/${id}/${id}.jsonc`,
    settings: { mcp: { anybrowser: { type: 'local', command: [entry.command, ...entry.args], timeout: 60_000 } } },
    moved: { XDG_CONFIG_HOME: `${id}/${id}.jsonc` },
  })),
])('$id', ({ id, command, file, settings = { mcpServers: { anybrowser: entry } }, moved }) => {
  const agent = agents.find((known) => known.id === id)!;

  it('is found by its command and set up in its own file', () => {
    const machine = testMachine();
    expect(agent.isFound(machine)).toBe(false);
    machine.addCommand(command);
    expect(agent.isFound(machine)).toBe(true);
    expect(agent.install(machine)).toEqual({ status: 'added', where: join(machine.home, file) });
    expect(parseYaml(machine.read(file))).toEqual(settings);
    expect(parseYaml(agent.byHand)).toEqual(settings);
    expect(agent.install(machine)).toEqual({ status: 'present', as: '"anybrowser"' });
  });

  it('is found by its settings', () => {
    const machine = testMachine();
    machine.write(file, '');
    expect(agent.isFound(machine)).toBe(true);
  });

  it.each(Object.entries(moved))('follows %s', (variable, inside) => {
    const machine = testMachine();
    machine.env[variable] = join(machine.home, 'moved');
    expect(agent.install(machine)).toEqual({ status: 'added', where: join(machine.home, 'moved', inside) });
  });
});

describe('agents of one company', () => {
  const found = (folder: string) => {
    const machine = testMachine();
    machine.folder(folder);
    return agents.filter((agent) => agent.isFound(machine)).map(({ id }) => id);
  };

  it('does not take Antigravity for Gemini CLI, which shares its folder', () => {
    expect(found('.gemini/antigravity')).toEqual(['antigravity']);
    expect(found('.gemini')).toEqual([]);
  });
});

it('finds Hermes Agent in its Windows folder', () => {
  const machine = testMachine({ platform: 'win32' });
  expect(agents.find(({ id }) => id === 'hermes')!.install(machine)).toEqual({ status: 'added', where: join(machine.home, 'AppData/Local/hermes/config.yaml') });
});
