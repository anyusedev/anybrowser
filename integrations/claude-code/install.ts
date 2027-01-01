import { join } from 'node:path';
import { SERVER_NAME } from '@anybrowser/protocol';
import type { Agent } from '../install/agent.ts';
import { findCommand, type Machine } from '../install/machine.ts';
import { settingsFileAgent } from '../install/settingsFile.ts';
import { launch } from '../launch.ts';

const findClaude = (machine: Machine) =>
  machine.env.CLAUDE_CODE_EXECPATH ||
  findCommand(machine, 'claude', [join(machine.home, '.local/bin'), join(machine.home, '.claude/local')]);

const userConfig = ({ env, home }: Machine) => join(env.CLAUDE_CONFIG_DIR || home, '.claude.json');

const withoutCommand = settingsFileAgent({
  id: 'claude-code',
  label: 'Claude Code',
  files: (machine) => [userConfig(machine)],
  foundBy: { paths: (machine) => [userConfig(machine)] },
  entry: { type: 'stdio', ...launch },
});

export const claudeCode: Agent = {
  ...withoutCommand,
  isFound: (machine) => withoutCommand.isFound(machine) || findClaude(machine) !== undefined,
  install(machine) {
    const claude = findClaude(machine);
    if (!claude) return withoutCommand.install(machine);
    const existing = withoutCommand.existing(machine);
    if (existing) return existing;
    const { ok, output } = machine.run(claude, ['mcp', 'add', '--scope', 'user', SERVER_NAME, '--', launch.command, ...launch.args]);
    return ok ? { status: 'added', where: userConfig(machine) } : { status: 'failed', reason: output || 'claude mcp add failed.' };
  },
};
