import { join } from 'node:path';
import { settingsFileAgent } from '../install/settingsFile.ts';

export const pi = settingsFileAgent({
  id: 'pi',
  label: 'Pi',
  files: ({ env, home }) => [join(env.PI_CODING_AGENT_DIR || join(home, '.pi/agent'), 'mcp.json')],
  foundBy: { command: 'pi' },
});
