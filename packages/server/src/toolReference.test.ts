import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { browserLabels, browsers } from '@anybrowser/protocol';
import { expect, it } from 'vitest';
import { liveSurface, surface } from './surface.ts';
import { replaceSection, toolReference } from './toolReference.ts';

const README = resolve(import.meta.dirname, '../../../README.md');

it('keeps the README in step with the tools; npm run docs:tools updates it', async () => {
  const { capabilities, extensionApis, mcpTools } = toolReference({ ...(await surface()), live: await liveSurface() });
  const withCapabilities = replaceSection(readFileSync(README, 'utf8'), 'What it can do in your browser', capabilities);
  const withTools = replaceSection(withCapabilities, 'MCP tools', mcpTools);
  await expect(replaceSection(withTools, 'Supported extension APIs', extensionApis)).toMatchFileSnapshot(README);
});

it('defines every tool, and lists each one once for its browser', async () => {
  const { tools, prompts } = await surface();
  const { capabilities, mcpTools } = toolReference({ tools, prompts, live: await liveSurface() });
  for (const { name } of tools) expect(mcpTools).toContain(`\`${name}\``);
  for (const browser of browsers) {
    const section = capabilities.split('### In ').find((part) => part.startsWith(`${browserLabels[browser]}\n`))!;
    const listed = [...section.matchAll(/\[`(\w+)`\]/g)].map(([, name]) => name!).filter((name) => !name.startsWith('browser_'));
    const offered = tools.filter(({ name }) => name.startsWith(`${browser}_`)).map(({ name }) => name.slice(browser.length + 1));
    expect(listed.sort()).toEqual(offered.sort());
  }
  for (const { name } of tools.filter((tool) => tool.name.startsWith('browser_'))) expect(capabilities).toContain(`(#${name})`);
});

it('replaces one section and leaves the others alone', () => {
  const markdown = '# Title\n\n## One\n\nold\n\n## Two\n\nkept\n';
  expect(replaceSection(markdown, 'One', 'new')).toBe('# Title\n\n## One\n\nnew\n\n## Two\n\nkept\n');
  expect(replaceSection(markdown, 'Two', 'new')).toBe('# Title\n\n## One\n\nold\n\n## Two\n\nnew\n');
  expect(() => replaceSection(markdown, 'Three', 'new')).toThrow('no "Three" section');
});
