import { join } from 'node:path';
import { settingsFileAgent } from '../install/settingsFile.ts';

export const kimi = settingsFileAgent({
  id: 'kimi',
  label: 'Kimi Code',
  files: ({ env, home }) => [join(env.KIMI_CODE_HOME || join(home, '.kimi-code'), 'mcp.json')],
  foundBy: { command: 'kimi' },
});
