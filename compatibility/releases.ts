import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SERVER_PACKAGE, SUPPORTED_RELEASES } from '../packages/protocol/src/constants.ts';
import { isNewerVersion } from '../packages/server/src/version.ts';

export const ROOT = resolve(import.meta.dirname, '..');
const REPOSITORY = 'anyusedev/anybrowser';
const FIRST_SUPPORTED_RELEASE = '0.7.0';

interface GitHubRelease {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  assets: { name: string; browser_download_url: string }[];
}

export interface ExtensionRelease {
  version: string;
  zipUrl: string;
}

export const nextVersion = (workspace: 'extension' | 'server'): string =>
  JSON.parse(readFileSync(join(ROOT, 'packages', workspace, 'package.json'), 'utf-8')).version;

const newestFirst = (a: string, b: string) => (isNewerVersion(a, b) ? -1 : isNewerVersion(b, a) ? 1 : 0);

export function supportedReleases(published: string[], next: string, supported = SUPPORTED_RELEASES): string[] {
  const releases = published.filter((version) => /^\d+\.\d+\.\d+$/.test(version) && !isNewerVersion(FIRST_SUPPORTED_RELEASE, version)).sort(newestFirst);
  const older = releases.filter((version) => isNewerVersion(next, version));
  return [...releases.filter((version) => !older.includes(version)), ...older.slice(0, supported)];
}

export const tagRef = (version: string) => `refs/tags/v${version}`;

export const zipAssetName = (version: string) => new RegExp(`^(anybrowser|agent-browser-bridge)-${version.replaceAll('.', '\\.')}\\.zip$`);

const run = (command: string, ...args: string[]) => execFileSync(command, args, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'inherit'] });

const githubReleases = (): GitHubRelease[] =>
  (JSON.parse(run('gh', 'api', `repos/${REPOSITORY}/releases?per_page=100`)) as GitHubRelease[]).filter((release) => !release.draft && !release.prerelease);

export function supportedExtensions(): ExtensionRelease[] {
  const releases = new Map(githubReleases().map((release) => [release.tag_name.replace(/^v/, ''), release]));
  return supportedReleases([...releases.keys()], nextVersion('server')).map((version) => {
    const zip = releases.get(version)!.assets.find((asset) => zipAssetName(version).test(asset.name));
    if (!zip) throw new Error(`Release v${version} has no extension zip.`);
    return { version, zipUrl: zip.browser_download_url };
  });
}

export function supportedServers(): string[] {
  const published = JSON.parse(run('npm', 'view', SERVER_PACKAGE, 'versions', '--json')) as string | string[];
  return supportedReleases([published].flat(), nextVersion('extension'));
}

export const serverRef = (version: string): string => run('npm', 'view', `${SERVER_PACKAGE}@${version}`, 'gitHead').trim() || tagRef(version);

export async function downloadExtension({ version, zipUrl }: ExtensionRelease, into: string): Promise<string> {
  const response = await fetch(zipUrl);
  if (!response.ok) throw new Error(`GitHub answered ${response.status} when asked for the extension ${version}.`);
  const dir = join(into, `extension-${version}`);
  mkdirSync(dir, { recursive: true });
  const zip = `${dir}.zip`;
  writeFileSync(zip, Buffer.from(await response.arrayBuffer()));
  run('unzip', '-q', '-o', zip, '-d', dir);
  return dir;
}

export function installServer(version: string, into: string): string {
  const dir = join(into, `server-${version}`);
  mkdirSync(dir, { recursive: true });
  run('npm', 'install', '--prefix', dir, '--ignore-scripts', '--no-audit', '--no-fund', `${SERVER_PACKAGE}@${version}`);
  return join(dir, 'node_modules', SERVER_PACKAGE, 'dist/index.js');
}
