import { join } from 'node:path';
import { yaml } from '../install/formats/yaml.ts';
import type { Machine } from '../install/machine.ts';
import { settingsFileAgent } from '../install/settingsFile.ts';
import { launch } from '../launch.ts';

function hermesFolder({ env, home, platform }: Machine): string {
  if (env.HERMES_HOME) return env.HERMES_HOME;
  return platform === 'win32' ? join(env.LOCALAPPDATA || join(home, 'AppData/Local'), 'hermes') : join(home, '.hermes');
}

export const hermes = settingsFileAgent({
  id: 'hermes',
  label: 'Hermes Agent',
  files: (machine) => [join(hermesFolder(machine), 'config.yaml')],
  foundBy: { command: 'hermes' },
  format: yaml,
  serversAt: ['mcp_servers'],
  entry: { ...launch, enabled: true },
});
