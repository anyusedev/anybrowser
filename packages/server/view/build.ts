import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { transformWithEsbuild, build } from 'vite';

const fromHere = (path: string) => resolve(import.meta.dirname, path);
const read = (path: string) => readFileSync(fromHere(path), 'utf8');

async function bundledScript(): Promise<string> {
  const { version } = JSON.parse(read('../package.json')) as { version: string };
  const result = await build({
    root: import.meta.dirname,
    configFile: false,
    logLevel: 'error',
    define: { VERSION: JSON.stringify(version) },
    build: { write: false, target: 'es2022', lib: { entry: fromHere('main.ts'), formats: ['iife'], name: 'liveView' } },
  });
  const [output] = [result].flat() as { output: { code: string }[] }[];
  return output!.output[0]!.code;
}

export async function buildView(): Promise<string> {
  const script = (await bundledScript()).replaceAll('</script', '<\\/script');
  const { code: style } = await transformWithEsbuild(read('style.css'), 'style.css', { loader: 'css', minify: true });
  return read('index.html')
    .replace('<style></style>', () => `<style>${style.trim()}</style>`)
    .replace('<script></script>', () => `<script>${script.trim()}</script>`);
}

export async function writeView(paths: { module: string; html: string }) {
  const html = await buildView();
  for (const path of Object.values(paths)) mkdirSync(dirname(path), { recursive: true });
  writeFileSync(paths.module, `export const LIVE_VIEW_HTML = ${JSON.stringify(html)};\n`);
  writeFileSync(paths.html, html);
}
