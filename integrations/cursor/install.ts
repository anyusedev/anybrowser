import { join } from 'node:path';
import { settingsFileAgent } from '../install/settingsFile.ts';

export const cursor = settingsFileAgent({
  id: 'cursor',
  label: 'Cursor (now Grok Build)',
  files: ({ home }) => [join(home, '.cursor/mcp.json')],
});
