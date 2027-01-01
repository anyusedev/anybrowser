import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'compatibility',
    include: ['e2e/**/*.test.ts'],
    exclude: ['e2e/agents/**', 'e2e/theme/**', 'e2e/localisation/**'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 60_000,
    maxWorkers: 4,
    globalSetup: ['e2e/support/globalSetup.ts'],
  },
});
