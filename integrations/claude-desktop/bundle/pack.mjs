import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const bundleDir = import.meta.dirname;
const integrationDir = resolve(bundleDir, '..');
const repoDir = resolve(bundleDir, '../../..');
const stageDir = join(integrationDir, 'dist');
const outputFile = resolve(process.argv[2] ?? join(integrationDir, 'agent-browser-bridge.mcpb'));

const run = (command, args) => execFileSync(command, args, { cwd: integrationDir, stdio: 'inherit' });

run('npx', ['vite', 'build', '--config', join(bundleDir, 'vite.config.ts')]);

const { version } = JSON.parse(readFileSync(join(repoDir, 'packages/server/package.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(bundleDir, 'manifest.json'), 'utf8'));
mkdirSync(stageDir, { recursive: true });
writeFileSync(join(stageDir, 'manifest.json'), `${JSON.stringify({ ...manifest, version }, null, 2)}\n`);
copyFileSync(join(repoDir, 'packages/extension/public/icons/icon-128.png'), join(stageDir, 'icon.png'));
copyFileSync(join(repoDir, 'LICENSE'), join(stageDir, 'LICENSE'));

run('npx', ['mcpb', 'validate', join(stageDir, 'manifest.json')]);
run('npx', ['mcpb', 'pack', stageDir, outputFile]);
