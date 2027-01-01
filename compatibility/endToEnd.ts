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
  tests?: string[];
}

const GO_SERVER_ENTRY = 'server/dist/anybrowser';

const withGoServer = (side: Side, released: Released[]): Released[] =>
  released.flatMap((release) => [
    release,
    side === 'extension'
      ? { ...release, name: `${release.name} in Go`, env: { ...release.env, E2E_SERVER_ENTRY: GO_SERVER_ENTRY } }
      : {
          ...release,
          name: `released server ${release.version} beside this server in Go`,
          env: { ...release.env, E2E_BUILT_SERVER_ENTRY: GO_SERVER_ENTRY },
          tests: ['e2e/compatibility/servers.test.ts'],
        },
  ]);

async function released(side: Side, into: string, only?: string): Promise<Released[]> {
  const isChosen = (version: string) => only === undefined || version === only;
  if (side === 'server') {
    return supportedServers().filter(isChosen).map((version) => ({
      name: `released server ${version} with this extension`,
      version,
      env: { E2E_SERVER_ENTRY: installServer(version, into), E2E_SERVER_VERSION: version },
    }));
  }
  return Promise.all(
    supportedExtensions()
      .filter(({ version }) => isChosen(version))
      .map(async (release) => ({
        name: `released extension ${release.version} with this server`,
        version: release.version,
        env: { E2E_EXTENSION_DIST: await downloadExtension(release, into) },
      })),
  );
}

function passes({ name, version, env, tests = [] }: Released, extraArgs: string[]): boolean {
  const hasFirefox = !isNewerVersion(FIRST_WITH_FIREFOX, version);
  console.log(`\nTesting the ${name}${hasFirefox ? '' : `, without Firefox, which ${FIRST_WITH_FIREFOX} added`}`);
  const args = ['vitest', 'run', '--config', 'vitest.compatibility.config.ts', ...(hasFirefox ? [] : ['--exclude', 'e2e/firefox/**']), ...tests, ...extraArgs];
  return spawnSync('npx', args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } }).status === 0;
}

const args = process.argv.slice(2);
const chosen = sides.filter((side) => side === args[0]);
if (chosen.length) args.shift();
const only = chosen.length && /^\d+\.\d+\.\d+$/.test(args[0] ?? '') ? args.shift() : undefined;
const downloads = mkdtempSync(join(tmpdir(), 'anybrowser-released-'));
const failed: string[] = [];
try {
  for (const side of chosen.length ? chosen : sides) {
    const releases = withGoServer(side, await released(side, downloads, only));
    if (!releases.length) throw new Error(`Found no supported release of the ${side}${only ? ` with version ${only}` : ''} to test against.`);
    for (const release of releases) if (!passes(release, args)) failed.push(release.name);
  }
} finally {
  rmSync(downloads, { recursive: true, force: true });
}

if (failed.length) {
  const problem = `Not compatible: ${failed.join('; ')}. See docs/compatibility.md.`;
  console.error(process.env.GITHUB_ACTIONS ? `::error::${problem}` : problem);
  process.exit(1);
}
