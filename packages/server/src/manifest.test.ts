import { expect, it } from 'vitest';
import { manifest } from '../../protocol/src/manifest.ts';
import { sharedSurface, surface } from './surface.ts';

it('gives the Go server every tool that this one offers', async () => {
  const browserTools = manifest().tools.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations }));
  const exported = [...(await sharedSurface()).tools, ...browserTools];
  expect(JSON.parse(JSON.stringify(exported))).toEqual((await surface()).tools);
});

it('gives the Go server the prompts with and without their argument', async () => {
  const { prompts, argumentPlaceholder } = await sharedSurface();
  expect(prompts).toHaveLength(2);
  for (const prompt of prompts) {
    expect(prompt.text).not.toContain(argumentPlaceholder);
    expect(prompt.textWithArgument).toContain(argumentPlaceholder);
  }
});
