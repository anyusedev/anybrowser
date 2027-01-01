export type PublishedVersions = (name: string) => Promise<string[] | undefined>;

export const publishedVersions: PublishedVersions = async (name) => {
  const address = `https://registry.npmjs.org/${name.replace('/', '%2f')}`;
  const response = await fetch(address, { headers: { accept: 'application/vnd.npm.install-v1+json' } });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`${address} answered ${response.status}`);
  const { versions } = (await response.json()) as { versions: Record<string, unknown> };
  return Object.keys(versions);
};

export interface ReleasePlan {
  publish: string[];
  unknownPrograms: string[];
}

export async function planRelease(version: string, programs: string[], entries: string[], lookup: PublishedVersions): Promise<ReleasePlan> {
  const found = new Map(await Promise.all([...programs, ...entries].map(async (name) => [name, await lookup(name)] as const)));
  const unknownPrograms = programs.filter((name) => !found.get(name));
  const isMissing = (name: string) => !found.get(name)?.includes(version);
  if (!entries.some(isMissing)) {
    throw new Error(`Version ${version} is already on npm under every name. Bump the version in packages/server/package.json first.`);
  }
  return { publish: [...programs.filter((name) => !unknownPrograms.includes(name)), ...entries].filter(isMissing), unknownPrograms };
}
