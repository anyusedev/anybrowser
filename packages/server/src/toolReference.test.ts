import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { surface } from './surface.ts';
import { replaceSection, toolReference } from './toolReference.ts';

const README = resolve(import.meta.dirname, '../../../README.md');

it('keeps the README in step with the tools; npm run docs:tools updates it', async () => {
  const { extensionApis, mcpTools } = toolReference(await surface());
  const withApis = replaceSection(readFileSync(README, 'utf8'), 'Supported extension APIs', extensionApis);
  await expect(replaceSection(withApis, 'MCP tools', mcpTools)).toMatchFileSnapshot(README);
});

it('documents every tool of every browser', async () => {
  const { tools, prompts } = await surface();
  const { mcpTools } = toolReference({ tools, prompts });
  for (const { name } of tools) expect(mcpTools).toContain(`\`${name}\``);
});

it('replaces one section and leaves the others alone', () => {
  const markdown = '# Title\n\n## One\n\nold\n\n## Two\n\nkept\n';
  expect(replaceSection(markdown, 'One', 'new')).toBe('# Title\n\n## One\n\nnew\n\n## Two\n\nkept\n');
  expect(replaceSection(markdown, 'Two', 'new')).toBe('# Title\n\n## One\n\nold\n\n## Two\n\nnew\n');
  expect(() => replaceSection(markdown, 'Three', 'new')).toThrow('no "Three" section');
});
