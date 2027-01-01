import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRODUCT_NAME, REPO_URL, SITE_URL } from '../../../site/config.ts';

const manifest = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf-8'));

export const LISTING_DESCRIPTION = 'Let any AI agent use your own signed-in browser: tabs, history, bookmarks and pages. Runs locally.';

export const registryListing = () => ({
  $schema: 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
  name: manifest.mcpName as string,
  title: PRODUCT_NAME,
  description: LISTING_DESCRIPTION,
  version: manifest.version as string,
  websiteUrl: SITE_URL,
  repository: { url: REPO_URL, source: 'github', subfolder: manifest.repository.directory as string },
  packages: [{ registryType: 'npm', identifier: manifest.name as string, version: manifest.version as string, transport: { type: 'stdio' } }],
});
