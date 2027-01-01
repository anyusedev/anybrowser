import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isNewerVersion } from '../packages/server/src/version.ts';
import { downloadExtension, installServer, ROOT, supportedExtensions, supportedServers } from './releases.ts';

const FIRST_WITH_FIREFOX = '0.8.0';
const sides = ['extension', 'server'] as const;
type Side = (typeof sides)[number];

interface Released {
  name: string;
  version: string;
  env: Record<string, string>;
}

async function released(side: Side, into: string): Promise<Released[]> {
  if (side === 'server') {
    return supportedServers().map((version) => ({
      name: `released server ${version} with this extension`,
      version,
      env: { E2E_SERVER_ENTRY: installServer(version, into), E2E_SERVER_VERSION: version },
    }));
  }
  return Promise.all(
    supportedExtensions().map(async (release) => ({
      name: `released extension ${release.version} with this server`,
      version: release.version,
      env: { E2E_EXTENSION_DIST: await downloadExtension(release, into) },
    })),
  );
}

function passes({ name, version, env }: Released, extraArgs: string[]): boolean {
  const hasFirefox = !isNewerVersion(FIRST_WITH_FIREFOX, version);
  console.log(`\nTesting the ${name}${hasFirefox ? '' : `, without Firefox, which ${FIRST_WITH_FIREFOX} added`}`);
  const args = ['vitest', 'run', '--config', 'vitest.compatibility.config.ts', ...(hasFirefox ? [] : ['--exclude', 'e2e/firefox/**']), ...extraArgs];
  return spawnSync('npx', args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } }).status === 0;
}

const [first, ...rest] = process.argv.slice(2);
const chosen = sides.filter((side) => side === first);
const extraArgs = chosen.length ? rest : process.argv.slice(2);
const downloads = mkdtempSync(join(tmpdir(), 'anybrowser-released-'));
const failed: string[] = [];
try {
  for (const side of chosen.length ? chosen : sides) {
    const releases = await released(side, downloads);
    if (!releases.length) throw new Error(`Found no released ${side} to test against.`);
    for (const release of releases) if (!passes(release, extraArgs)) failed.push(release.name);
  }
} finally {
  rmSync(downloads, { recursive: true, force: true });
}

if (failed.length) {
  const problem = `Not compatible: ${failed.join('; ')}. See docs/compatibility.md.`;
  console.error(process.env.GITHUB_ACTIONS ? `::error::${problem}` : problem);
  process.exit(1);
}
