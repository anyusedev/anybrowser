import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const protoDir = resolve(packageDir, '../../proto');
const serverSurface = resolve(packageDir, '../server/src/surface.ts');
const goDir = resolve(packageDir, '../../server/internal/schema/gen');

const template = {
  version: 'v2',
  clean: true,
  plugins: [{ local: 'protoc-gen-es', out: resolve(packageDir, 'src/gen'), opt: ['target=ts', 'import_extension=ts'] }],
};

const buf = (...args: string[]) => execFileSync('buf', args, { cwd: packageDir, stdio: 'inherit' });

buf('generate', protoDir, '--template', JSON.stringify(template));

rmSync(goDir, { recursive: true, force: true });
mkdirSync(goDir, { recursive: true });
buf('build', protoDir, '--as-file-descriptor-set', '--exclude-source-info', '-o', resolve(goDir, 'api.binpb'));

const vite = await createServer({ root: packageDir, configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null } });
try {
  const { manifest } = await vite.ssrLoadModule('/src/manifest.ts');
  const { fixtures } = await vite.ssrLoadModule('/src/fixtures.ts');
  const { sharedSurface } = await vite.ssrLoadModule(serverSurface);
  writeFileSync(resolve(goDir, 'manifest.json'), JSON.stringify(manifest()));
  writeFileSync(resolve(goDir, 'surface.json'), JSON.stringify(await sharedSurface()));
  writeFileSync(resolve(goDir, 'fixtures.json'), JSON.stringify(fixtures()));
} finally {
  await vite.close();
}
