import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { SESSIONS_SHARE_A_SERVER, withoutLauncher, type ServerProcess } from './harness.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const SOURCES = ['proto', 'integrations', 'packages/protocol', 'packages/server', 'packages/extension', 'server', 'tsconfig.base.json', 'package.json'];
const WORKSPACE_SCOPE = '@anybrowser';
const BUILT = /(^|\/)(node_modules|dist|dist-firefox|safari-app|gen)(\/|$)/;

export const CHANGED_VERSION = '99.0.0';

export interface Change {
  file: string;
  find: string | RegExp;
  replace: string;
}

export interface ChangedRelease {
  server: ServerProcess;
  extensionRoot: string;
  remove(): void;
}

function linkDependencies(root: string) {
  const from = join(ROOT, 'node_modules');
  const to = join(root, 'node_modules');
  mkdirSync(join(to, WORKSPACE_SCOPE), { recursive: true });
  for (const name of readdirSync(from)) if (name !== WORKSPACE_SCOPE) symlinkSync(join(from, name), join(to, name));
  symlinkSync(join(root, 'packages/protocol'), join(to, WORKSPACE_SCOPE, 'protocol'));
  symlinkSync(join(root, 'integrations'), join(to, WORKSPACE_SCOPE, 'integrations'));
}

function applyChange(root: string, { file, find, replace }: Change) {
  const path = join(root, file);
  const before = readFileSync(path, 'utf-8');
  const found = typeof find === 'string' ? before.includes(find) : find.test(before);
  if (!found) throw new Error(`${file} no longer contains ${find}, so update the change in the test.`);
  writeFileSync(path, before.replace(find, () => replace));
}

function buildServer(root: string) {
  const [cwd, command, ...args] = SESSIONS_SHARE_A_SERVER
    ? ['server', 'go', 'build', '-o', 'dist/', './cmd/anybrowser']
    : ['packages/server', join(ROOT, 'node_modules/.bin/vite'), 'build', '--logLevel', 'error'];
  execFileSync(command!, args, { cwd: join(root, cwd!), stdio: ['ignore', 'ignore', 'inherit'] });
}

const serverIn = (root: string) => withoutLauncher(join(root, SESSIONS_SHARE_A_SERVER ? 'server/dist/anybrowser' : 'packages/server/dist/index.js'), join(root, 'shared-server'));

export function buildChangedRelease(part: 'server' | 'extension', changes: Change[]): ChangedRelease {
  const root = mkdtempSync(join(tmpdir(), `anybrowser-e2e-changed-${part}-`));
  const remove = () => rmSync(root, { recursive: true, force: true });
  try {
    for (const source of SOURCES) cpSync(join(ROOT, source), join(root, source), { recursive: true, filter: (path) => !BUILT.test(path.slice(ROOT.length)) });
    linkDependencies(root);
    const packageFile = `packages/${part}/package.json`;
    const { version } = JSON.parse(readFileSync(join(root, packageFile), 'utf-8'));
    for (const change of [...changes, { file: packageFile, find: `"version": "${version}"`, replace: `"version": "${CHANGED_VERSION}"` }]) applyChange(root, change);
    execFileSync(process.execPath, ['scripts/generate.ts'], {
      cwd: join(root, 'packages/protocol'),
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, PATH: `${join(ROOT, 'node_modules/.bin')}:${process.env.PATH}` },
    });
    if (part === 'server') buildServer(root);
    return { server: serverIn(root), extensionRoot: join(root, 'packages/extension'), remove };
  } catch (error) {
    remove();
    throw error;
  }
}
