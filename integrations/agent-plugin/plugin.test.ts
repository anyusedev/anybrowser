import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { NO_UPDATE_ARGUMENT, SERVER_NAME, SERVER_PACKAGE, STATUS_TOOL } from '@anybrowser/protocol';
import { MIN_NODE_VERSION, launch } from '../launch.ts';

const pluginDir = join(import.meta.dirname, 'anybrowser');
const read = (path: string) => readFileSync(join(pluginDir, path), 'utf8');

describe('shared agent plugin', () => {
  const manifest = JSON.parse(read('plugin.json'));
  const mcp = JSON.parse(read('mcp.json'));

  it('targets one version of the Agent Plugins format', () => {
    expect(manifest.$schema).toBe('https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
    expect(mcp.$schema).toBe('https://agent-plugins.org/schemas/1.0.0/mcp.schema.json');
  });

  it('starts the published server at an exact version that does not update itself', () => {
    expect(mcp.mcpServers).toEqual({
      [SERVER_NAME]: {
        type: 'stdio',
        command: launch.command,
        args: [...launch.args.slice(0, -1), expect.stringMatching(new RegExp(`^${SERVER_PACKAGE}@\\d+\\.\\d+\\.\\d+$`)), NO_UPDATE_ARGUMENT],
      },
    });
  });

  it('tells Hermes Agent the same as every other agent', () => {
    const { name, version, description } = manifest;
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(parse(read('plugin.yaml'))).toEqual({ name, version, description });
  });

  it('carries the licence of this repository', () => {
    expect(read('LICENSE')).toBe(readFileSync(join(import.meta.dirname, '../../LICENSE'), 'utf8'));
  });

  it('keeps the setup skill in step with the server', () => {
    const setupSkill = read('skills/setup/SKILL.md');
    expect(setupSkill).toContain(`\`${STATUS_TOOL}\``);
    expect(setupSkill).toContain(`\`${SERVER_PACKAGE}\``);
    expect(setupSkill).toContain(`Node.js ${MIN_NODE_VERSION} or later`);
  });
});
