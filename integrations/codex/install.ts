import { join } from 'node:path';
import { toml } from '../install/formats/toml.ts';
import { settingsFileAgent } from '../install/settingsFile.ts';
import { launch } from '../launch.ts';

export const codex = settingsFileAgent({
  id: 'codex',
  label: 'Codex',
  files: ({ env, home }) => [join(env.CODEX_HOME || join(home, '.codex'), 'config.toml')],
  foundBy: { command: 'codex' },
  format: toml,
  serversAt: ['mcp_servers'],
  entry: { ...launch, startup_timeout_sec: 60 },
});
