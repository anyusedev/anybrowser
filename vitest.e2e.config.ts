import { defineConfig } from 'vitest/config';

const suite = {
  include: ['e2e/!(compatibility|agents|package)/**/*.test.ts'],
  environment: 'node' as const,
  testTimeout: 30_000,
  hookTimeout: 60_000,
};

export default defineConfig({
  test: {
    maxWorkers: 4,
    globalSetup: ['e2e/support/globalSetup.ts'],
    projects: [
      { test: { ...suite, name: 'npm' } },
      { test: { ...suite, name: 'mcpb', env: { E2E_SERVER_ENTRY: 'integrations/claude-desktop/dist/server/index.js' } } },
      { test: { ...suite, name: 'go', env: { E2E_SERVER_ENTRY: 'server/dist/anybrowser' } } },
      { test: { ...suite, name: 'package', include: ['e2e/package/**/*.test.ts'] } },
    ],
  },
});
