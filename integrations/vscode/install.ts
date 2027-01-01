import { join } from 'node:path';
import { appDataFolder, type Machine } from '../install/machine.ts';
import { settingsFileAgent } from '../install/settingsFile.ts';
import { launch } from '../launch.ts';

const copilotFolder = ({ env, home }: Machine) => env.COPILOT_HOME || join(home, '.copilot');

export const vscode = settingsFileAgent({
  id: 'vscode',
  label: 'VS Code (and Copilot CLI)',
  files: (machine) => [join(copilotFolder(machine), 'mcp-config.json')],
  foundBy: { command: 'copilot', paths: (machine) => [copilotFolder(machine), join(appDataFolder(machine), 'Code/User')] },
  entry: { type: 'stdio', ...launch, tools: ['*'] },
});
