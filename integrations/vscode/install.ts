import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Agent } from '../install/agent.ts';
import { addToJsonConfig } from '../install/jsonConfig.ts';
import { appDataFolder, type Machine } from '../install/machine.ts';
import { launch } from '../launch.ts';

const copilotFolder = ({ env, home }: Machine) => env.COPILOT_HOME || join(home, '.copilot');

export const vscode: Agent = {
  id: 'vscode',
  label: 'VS Code (and Copilot CLI)',
  isFound: (machine) => existsSync(copilotFolder(machine)) || existsSync(join(appDataFolder(machine), 'Code/User')),
  install: (machine) => addToJsonConfig(join(copilotFolder(machine), 'mcp-config.json'), { type: 'stdio', ...launch, tools: ['*'] }),
};
