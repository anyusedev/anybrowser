import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

export interface Machine {
  platform: NodeJS.Platform;
  home: string;
  env: NodeJS.ProcessEnv;
  run(command: string, args: string[]): { ok: boolean; output: string };
}

const SHELL_SAFE = /^[\w@/.:\\-]+$/;
const quoteForCmd = (part: string) => (SHELL_SAFE.test(part) ? part : `"${part}"`);

export const thisMachine = (): Machine => ({
  platform: process.platform,
  home: homedir(),
  env: process.env,
  run(command, args) {
    const options = { encoding: 'utf8', timeout: 60_000 } as const;
    const result =
      process.platform === 'win32'
        ? spawnSync([command, ...args].map(quoteForCmd).join(' '), { ...options, shell: true })
        : spawnSync(command, args, options);
    const output = [result.stderr, result.stdout, result.error?.message].filter(Boolean).join('\n').trim();
    return { ok: result.status === 0, output };
  },
});

const isExecutable = (path: string) => {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

export function findCommand(machine: Machine, name: string, otherFolders: string[] = []): string | undefined {
  const folders = [...(machine.env.PATH ?? machine.env.Path ?? '').split(delimiter).filter(Boolean), ...otherFolders];
  const names = machine.platform === 'win32' ? ['.exe', '.cmd', '.bat'].map((extension) => name + extension) : [name];
  return folders.flatMap((folder) => names.map((file) => join(folder, file))).find(isExecutable);
}

export function appDataFolder({ platform, home, env }: Machine): string {
  if (platform === 'darwin') return join(home, 'Library/Application Support');
  if (platform === 'win32') return env.APPDATA || join(home, 'AppData/Roaming');
  return env.XDG_CONFIG_HOME || join(home, '.config');
}

export const readIfExists = (path: string): string => (existsSync(path) ? readFileSync(path, 'utf8') : '');

export function replaceFile(path: string, content: string) {
  mkdirSync(dirname(path), { recursive: true });
  const target = existsSync(path) ? realpathSync(path) : path;
  const mode = existsSync(target) ? statSync(target).mode & 0o777 : 0o600;
  const temporary = `${target}.${process.pid}.tmp`;
  writeFileSync(temporary, content, { mode });
  renameSync(temporary, target);
}
