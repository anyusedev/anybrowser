import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'agents',
    include: ['e2e/agents/agents.test.ts'],
    environment: 'node',
    hookTimeout: 60_000,
    maxWorkers: 1,
    maxConcurrency: 4,
    globalSetup: ['e2e/support/globalSetup.ts'],
  },
});
