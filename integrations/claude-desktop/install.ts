import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Agent } from '../install/agent.ts';
import { appDataFolder, type Machine } from '../install/machine.ts';
import { settingsFileAgent } from '../install/settingsFile.ts';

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

const settingsFile = settingsFileAgent({
  id: 'claude-desktop',
  label: 'Claude Desktop',
  files: (machine) => [join(claudeFolder(machine), 'claude_desktop_config.json')],
});

export const claudeDesktop: Agent = {
  ...settingsFile,
  install: (machine) =>
    hasBundle(claudeFolder(machine)) ? { status: 'present', as: 'a Claude Desktop extension' } : settingsFile.install(machine),
};
