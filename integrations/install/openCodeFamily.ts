import { join } from 'node:path';
import { launch } from '../launch.ts';
import type { Machine } from './machine.ts';
import { settingsFileAgent } from './settingsFile.ts';

interface OpenCodeFork {
  id: string;
  label: string;
  fileNames: [string, ...string[]];
}

const configFolder = ({ env, home }: Machine, id: string) => join(env.XDG_CONFIG_HOME || join(home, '.config'), id);

export const openCodeFamilyAgent = ({ id, label, fileNames: [first, ...others] }: OpenCodeFork) =>
  settingsFileAgent({
    id,
    label,
    files(machine) {
      const folder = configFolder(machine, id);
      return [join(folder, first), ...others.map((name) => join(folder, name))];
    },
    foundBy: { command: id },
    serversAt: ['mcp'],
    entry: { type: 'local', command: [launch.command, ...launch.args], timeout: 60_000 },
  });
