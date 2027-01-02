export function releaseVersionProblem(extension: string, server: string): string | undefined {
  if (extension === server) return undefined;
  return `This would release ${extension} with a Claude Desktop extension marked ${server}, because packages/extension/package.json has ${extension} and packages/server/package.json has ${server}. Give both the same version on main first; see docs/npm-publishing.md#version-numbers.`;
}
