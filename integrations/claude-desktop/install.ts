import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Agent } from '../install/agent.ts';
import { addToJsonConfig } from '../install/jsonConfig.ts';
import { appDataFolder, type Machine } from '../install/machine.ts';
import { launch } from '../launch.ts';

const MICROSOFT_STORE_FOLDER = 'AppData/Local/Packages/Claude_pzs8sxrjxfjjc/LocalCache/Roaming/Claude';
const BUNDLE_FOLDER = /anybrowser|agent-browser-bridge/;

function claudeFolder(machine: Machine): string {
  const fromStore = join(machine.home, MICROSOFT_STORE_FOLDER);
  return machine.platform === 'win32' && existsSync(fromStore) ? fromStore : join(appDataFolder(machine), 'Claude');
}

function hasBundle(folder: string): boolean {
  const extensions = join(folder, 'Claude Extensions');
  return existsSync(extensions) && readdirSync(extensions).some((name) => BUNDLE_FOLDER.test(name));
}

export const claudeDesktop: Agent = {
  id: 'claude-desktop',
  label: 'Claude Desktop',
  isFound: (machine) => existsSync(claudeFolder(machine)),
  install(machine) {
    const folder = claudeFolder(machine);
    if (hasBundle(folder)) return { status: 'present', as: 'a Claude Desktop extension' };
    return addToJsonConfig(join(folder, 'claude_desktop_config.json'), launch);
  },
};
