import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LISTING_DESCRIPTION, registryListing } from './listing.ts';

const packageManifest = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf-8'));

describe('the MCP Registry listing', () => {
  it('fits the description limit', () => {
    expect(LISTING_DESCRIPTION.length).toBeLessThanOrEqual(100);
  });

  it('uses a name that this organisation can publish', () => {
    expect(registryListing().name).toMatch(/^io\.github\.anyusedev\//);
  });

  it('points at the npm package that carries the same name', () => {
    const listing = registryListing();
    expect(listing.packages).toEqual([{ registryType: 'npm', identifier: packageManifest.name, version: packageManifest.version, transport: { type: 'stdio' } }]);
    expect(listing.name).toBe(packageManifest.mcpName);
  });
});
