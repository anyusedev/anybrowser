import { join } from 'node:path';
import { settingsFileAgent } from '../install/settingsFile.ts';
import type { Machine } from '../install/machine.ts';

const settings = ({ env, home }: Machine) => join(env.GEMINI_CLI_HOME || home, '.gemini/settings.json');

export const geminiCli = settingsFileAgent({
  id: 'gemini-cli',
  label: 'Gemini CLI',
  files: (machine) => [settings(machine)],
  foundBy: { command: 'gemini', paths: (machine) => [settings(machine)] },
});
