import { join } from 'node:path';
import type { Machine } from '../install/machine.ts';
import { settingsFileAgent } from '../install/settingsFile.ts';

const clineFolder = ({ env, home }: Machine) => env.CLINE_DIR || join(home, '.cline');
const dataFolder = (machine: Machine) => machine.env.CLINE_DATA_DIR || join(clineFolder(machine), 'data');

export const cline = settingsFileAgent({
  id: 'cline',
  label: 'Cline',
  files: (machine) => [machine.env.CLINE_MCP_SETTINGS_PATH || join(dataFolder(machine), 'settings/cline_mcp_settings.json')],
  foundBy: { command: 'cline', paths: (machine) => [clineFolder(machine)] },
});
