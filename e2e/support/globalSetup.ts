import type { TestProject } from 'vitest/node';
import { createTestBridges, removeTestBridge, shareTestBridges } from './harness.ts';

export default async function setup({ config }: TestProject) {
  const bridges = await createTestBridges(config.maxWorkers);
  shareTestBridges(bridges);
  return () => bridges.forEach(removeTestBridge);
}
