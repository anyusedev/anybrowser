import { chmodSync, lstatSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import type { Format } from './formats/format.ts';
import { json } from './formats/json.ts';
import { toml } from './formats/toml.ts';
import { yaml } from './formats/yaml.ts';
import { settingsFileAgent } from './settingsFile.ts';
import { testMachine } from './testMachine.ts';

const entry = { command: 'npx', args: ['-y', '@anyusedev/anybrowser@latest'] };

const agentFor = (files: string[], format: Format = json, serversAt = ['mcpServers']) =>
  settingsFileAgent({
    id: 'test',
    label: 'Test',
    files: ({ home }) => files.map((file) => join(home, file)) as [string, ...string[]],
    format,
    serversAt,
  });

function addTo(content?: string, format: Format = json, serversAt?: string[]) {
  const machine = testMachine();
  if (content !== undefined) machine.write('config', content);
  const outcome = agentFor(['config'], format, serversAt).install(machine);
  return { outcome, text: machine.has('config') ? machine.read('config') : '' };
}

describe('a JSON settings file', () => {
  it.each([
    ['a missing file', undefined],
    ['an empty file', ''],
    ['an empty object', '{}'],
    ['an empty server list', '{\n  "mcpServers": {}\n}\n'],
    ['an empty server list over two lines', '{\n  "mcpServers": {\n  }\n}\n'],
  ])('writes a tidy config into %s', (_name, content) => {
    const { outcome, text } = addTo(content);
    expect(outcome.status).toBe('added');
    expect(text.trim()).toBe(JSON.stringify({ mcpServers: { anybrowser: entry } }, null, 2));
  });

  it('leaves every other byte as it was', () => {
    const before = '{\n\t// mine\n\t"theme": "dark",\n\t"mcpServers": {\n\t\t"other": { "command": "foo" }, // keep\n\t},\n}\n';
    const { text } = addTo(before);
    const added = '\n\t\t"anybrowser": {\n\t\t\t"command": "npx",\n\t\t\t"args": [\n\t\t\t\t"-y",\n\t\t\t\t"@anyusedev/anybrowser@latest"\n\t\t\t]\n\t\t},';
    expect(text).toContain(added);
    expect(text.replace(added, '')).toBe(before);
  });

  it.each(['{"a":1}', '{"mcpServers":{"other":{"command":"foo"}}}', '\uFEFF{\r\n    "a": 1\r\n}\r\n'])('keeps %j valid', (before) => {
    const { text } = addTo(before);
    const bare = (content: string) => content.replace('\uFEFF', '');
    const { mcpServers, ...rest } = parse(bare(text));
    const { mcpServers: serversBefore, ...restBefore } = parse(bare(before));
    expect(rest).toEqual(restBefore);
    expect(mcpServers).toEqual({ ...serversBefore, anybrowser: entry });
    expect(text.startsWith('\uFEFF')).toBe(before.startsWith('\uFEFF'));
    expect(/[^\r]\n/.test(text) && text.includes('\r\n')).toBe(false);
  });

  it.each(['{ "mcpServers": ', '[]', '{ "mcpServers": [] }'])('leaves %j alone', (before) => {
    const { outcome, text } = addTo(before);
    expect(outcome.status).toBe('failed');
    expect(text).toBe(before);
  });

  it.each(['@anyusedev/anybrowser@latest', 'agent-browser-bridge-mcp@latest', 'agent-browser-bridge-mcp'])('recognises a server that starts %s under any name', (spec) => {
    const before = JSON.stringify({ mcpServers: { browser: { command: 'npx', args: ['-y', spec] } } });
    const { outcome, text } = addTo(before);
    expect(outcome).toEqual({ status: 'present', as: '"browser"' });
    expect(text).toBe(before);
  });

  it('does not replace a different server with the same name', () => {
    const before = JSON.stringify({ mcpServers: { anybrowser: { command: 'node', args: ['mine.js'] } } });
    const { outcome, text } = addTo(before);
    expect(outcome.status).toBe('failed');
    expect(text).toBe(before);
  });

  it('keeps links and permissions', () => {
    const machine = testMachine();
    machine.write('dotfiles/mcp.json', '{}');
    chmodSync(join(machine.home, 'dotfiles/mcp.json'), 0o640);
    symlinkSync(join(machine.home, 'dotfiles/mcp.json'), join(machine.home, 'mcp.json'));
    agentFor(['mcp.json']).install(machine);
    expect(lstatSync(join(machine.home, 'mcp.json')).isSymbolicLink()).toBe(true);
    expect(machine.read('dotfiles/mcp.json')).toContain('anybrowser');
    expect(statSync(join(machine.home, 'dotfiles/mcp.json')).mode & 0o777).toBe(0o640);
  });

  it('recognises a server whose command is inside a transport', () => {
    const before = JSON.stringify({ mcpServers: { browser: { transport: { type: 'stdio', ...entry } } } });
    expect(addTo(before).outcome).toEqual({ status: 'present', as: '"browser"' });
  });

  it.each(['{}', '{ "mcp": {} }', '{ "mcp": { "servers": {} } }', '{ "mcp": { "timeout": 5, "servers": { "other": {} } }, "a": 1 }'])('adds a server deeper in %j', (before) => {
    const { mcp, ...rest } = parse(before);
    expect(parse(addTo(before, json, ['mcp', 'servers']).text)).toEqual({
      ...rest,
      mcp: { ...mcp, servers: { ...mcp?.servers, anybrowser: entry } },
    });
  });
});

describe('an agent with several possible settings files', () => {
  const agent = agentFor(['first.json', 'second.json']);

  it('creates the first when there is none', () => {
    const machine = testMachine();
    expect(agent.install(machine)).toEqual({ status: 'added', where: join(machine.home, 'first.json') });
  });

  it('changes the one that exists', () => {
    const machine = testMachine();
    machine.write('second.json', '{}');
    expect(agent.install(machine)).toEqual({ status: 'added', where: join(machine.home, 'second.json') });
    expect(machine.has('first.json')).toBe(false);
  });

  it('notices a server in any of them', () => {
    const machine = testMachine();
    machine.write('first.json', '{}');
    machine.write('second.json', JSON.stringify({ mcpServers: { mine: entry } }));
    expect(agent.install(machine)).toEqual({ status: 'present', as: '"mine"' });
    expect(machine.read('first.json')).toBe('{}');
  });
});

describe('a TOML settings file', () => {
  it('adds a table after the existing settings', () => {
    const before = 'model = "x" # keep\n\n[servers.other]\ncommand = "foo"\n';
    const { text } = addTo(before, toml, ['servers']);
    expect(text.startsWith(before)).toBe(true);
    expect(toml.parse(text)).toEqual({ model: 'x', servers: { other: { command: 'foo' }, anybrowser: entry } });
  });

  it.each(['model = ', 'servers = { other = { command = "foo" } }\n'])('leaves %j alone', (before) => {
    const { outcome, text } = addTo(before, toml, ['servers']);
    expect(outcome.status).toBe('failed');
    expect(text).toBe(before);
  });
});

describe('a YAML settings file', () => {
  const addToYaml = (before?: string) => addTo(before, yaml, ['servers']);
  const added = "  anybrowser:\n    command: npx\n    args:\n      - -y\n      - \"@anyusedev/anybrowser@latest\"\n";

  it.each([undefined, '', '# only a comment\n', 'model: x # keep\n'])('adds the server list to %j', (before) => {
    const { text } = addToYaml(before);
    expect(text).toBe(`${before ? `${before}\n` : ''}servers:\n${added}`);
  });

  it('adds to a list without touching anything else', () => {
    const before = 'model: x\nservers: # mine\n  # the first\n  other:\n    command: foo # keep\n\n# ── Notes ──\nlast: [1, 2]\n';
    const { text } = addToYaml(before);
    expect(text.replace(added.trimStart(), '').replace('  \n', '')).toContain('command: foo # keep\n\n# ── Notes ──\nlast: [1, 2]\n');
    expect(text).toContain('servers: # mine\n  # the first\n  anybrowser:');
    expect(yaml.parse(text)).toEqual({ model: 'x', servers: { anybrowser: entry, other: { command: 'foo' } }, last: [1, 2] });
  });

  it.each(['servers:\nlast: 1\n', 'servers: {}\nlast: 1\n', 'servers: null\nlast: 1\n', 'servers: # none yet\nlast: 1\n', 'servers:\r\n    other:\r\n        command: foo\r\nlast: 1\r\n'])(
    'keeps %j valid',
    (before) => {
      const { text } = addToYaml(before);
      const servers = yaml.parse(before)!.servers as object | null;
      expect(yaml.parse(text)).toEqual({ servers: { ...servers, anybrowser: entry }, last: 1 });
      expect(/[^\r]\n/.test(text) && text.includes('\r\n')).toBe(false);
    },
  );

  it.each(['servers: {other: {command: foo}}\n', 'servers: [', '- a\n', 'servers: text\n', 'a: 1\n---\nb: 2\n'])('leaves %j alone', (before) => {
    const { outcome, text } = addToYaml(before);
    expect(outcome.status).toBe('failed');
    expect(text).toBe(before);
  });
});
