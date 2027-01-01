import { join } from 'node:path';
import { settingsFileAgent } from '../install/settingsFile.ts';

export const qwen = settingsFileAgent({
  id: 'qwen',
  label: 'Qwen Code',
  files: ({ env, home }) => [join(env.QWEN_HOME || join(home, '.qwen'), 'settings.json')],
  foundBy: { command: 'qwen' },
});
