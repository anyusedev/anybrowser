import type { TestProject } from 'vitest/node';
import { createSharedServerDir, createTestBridges, removeProfile, removeTestBridge, shareTestBridges } from './harness.ts';

export default async function setup({ config }: TestProject) {
  const bridges = await createTestBridges(config.maxWorkers);
  const serverDir = createSharedServerDir();
  shareTestBridges(bridges);
  return () => {
    bridges.forEach(removeTestBridge);
    removeProfile(serverDir);
  };
}
