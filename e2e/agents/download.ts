import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

interface Archive {
  url: string;
  sha256: string;
}

const DOWNLOADS = join(import.meta.dirname, '.downloads');
const system = `${process.platform}-${process.arch}`;
const agents: Record<string, Record<string, Archive>> = JSON.parse(await readFile(join(import.meta.dirname, 'downloads.json'), 'utf8'));

async function download(id: string, { url, sha256 }: Archive) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}.`);
  const content = Buffer.from(await response.arrayBuffer());
  const received = createHash('sha256').update(content).digest('hex');
  if (received !== sha256) throw new Error(`${url} has the checksum ${received}, not ${sha256}.`);

  const folder = join(DOWNLOADS, id);
  const archive = `${folder}.tar.gz`;
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  await writeFile(archive, content);
  await promisify(execFile)('tar', ['-xzf', archive, '-C', folder]);
  await rm(archive);
}

await Promise.all(
  Object.entries(agents).map(async ([id, archives]) => {
    const archive = archives[system];
    if (archive) await download(id, archive);
    else console.warn(`downloads.json has no ${id} for ${system}, so its tests will fail here.`);
  }),
);
