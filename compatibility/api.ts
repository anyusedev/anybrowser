import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apiChanges } from './apiChanges.ts';
import { loadApi } from './loadApi.ts';
import { ROOT, serverRef, supportedExtensions, supportedServers, tagRef } from './releases.ts';

interface Release {
  name: string;
  ref: string;
  extensionVersion?: string;
}

const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

function releasedProtoDir(ref: string, into: string): string | undefined {
  git('fetch', '--quiet', '--depth=1', 'origin', ref);
  const commit = git('rev-parse', 'FETCH_HEAD^{commit}');
  if (!git('ls-tree', commit, 'proto')) return undefined;
  const dir = join(into, commit);
  mkdirSync(dir, { recursive: true });
  const archive = join(into, `${commit}.tar`);
  git('archive', '--output', archive, commit, 'proto');
  execFileSync('tar', ['-xf', archive, '-C', dir]);
  return join(dir, 'proto');
}

const releases: Release[] = [
  ...supportedExtensions().map(({ version }) => ({ name: `extension ${version}`, ref: tagRef(version), extensionVersion: version })),
  ...supportedServers().map((version) => ({ name: `server ${version}`, ref: serverRef(version) })),
];
const work = mkdtempSync(join(tmpdir(), 'anybrowser-released-api-'));
const problems: string[] = [];
try {
  const next = loadApi(join(ROOT, 'proto'));
  for (const { name, ref, extensionVersion } of releases) {
    const proto = releasedProtoDir(ref, work);
    if (!proto) {
      console.log(`The released ${name} has no typed API, so there is nothing to compare.`);
      continue;
    }
    const changes = apiChanges(loadApi(proto), next, extensionVersion);
    console.log(`Compared the API with the released ${name}: ${changes.length || 'no'} problem${changes.length === 1 ? '' : 's'}.`);
    problems.push(...changes.map((change) => `Does not fit the released ${name}: ${change}. See docs/compatibility.md.`));
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

for (const problem of problems) console.error(process.env.GITHUB_ACTIONS ? `::error::${problem}` : problem);
if (problems.length) process.exit(1);
