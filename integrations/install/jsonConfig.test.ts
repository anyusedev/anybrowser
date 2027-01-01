import { chmodSync, lstatSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import { launch } from '../launch.ts';
import { addToJsonConfig } from './jsonConfig.ts';
import { testMachine } from './testMachine.ts';

const entry = { command: 'npx', args: ['-y', '@anyusedev/anybrowser@latest'] };

function addTo(content?: string) {
  const machine = testMachine();
  if (content !== undefined) machine.write('config.json', content);
  const outcome = addToJsonConfig(join(machine.home, 'config.json'), launch);
  return { outcome, text: machine.read('config.json') };
}

describe('addToJsonConfig', () => {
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
    addToJsonConfig(join(machine.home, 'mcp.json'), launch);
    expect(lstatSync(join(machine.home, 'mcp.json')).isSymbolicLink()).toBe(true);
    expect(machine.read('dotfiles/mcp.json')).toContain('anybrowser');
    expect(statSync(join(machine.home, 'dotfiles/mcp.json')).mode & 0o777).toBe(0o640);
  });
});
