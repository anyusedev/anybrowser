import { join } from 'node:path';
import { settingsFileAgent } from '../install/settingsFile.ts';

const SIGNS = ['config', 'antigravity', 'antigravity-cli'];

export const antigravity = settingsFileAgent({
  id: 'antigravity',
  label: 'Google Antigravity',
  files: ({ home }) => [join(home, '.gemini/config/mcp_config.json')],
  foundBy: { command: 'agy', paths: ({ home }) => SIGNS.map((folder) => join(home, '.gemini', folder)) },
});
