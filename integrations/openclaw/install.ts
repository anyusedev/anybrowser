import { join } from 'node:path';
import type { Machine } from '../install/machine.ts';
import { settingsFileAgent } from '../install/settingsFile.ts';
import { launch } from '../launch.ts';

const stateFolder = ({ env, home }: Machine) => env.OPENCLAW_STATE_DIR || join(env.OPENCLAW_HOME || home, '.openclaw');

export const openclaw = settingsFileAgent({
  id: 'openclaw',
  label: 'OpenClaw',
  files: (machine) => [machine.env.OPENCLAW_CONFIG_PATH || join(stateFolder(machine), 'openclaw.json')],
  foundBy: { command: 'openclaw' },
  serversAt: ['mcp', 'servers'],
  entry: { ...launch, connectionTimeoutMs: 60_000 },
});
