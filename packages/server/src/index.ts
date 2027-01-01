import { env } from 'node:process';
import { findProgram, runProgram, SHARED_ENV } from './program.ts';

if (env[SHARED_ENV] === '1') {
  const program = findProgram();
  const problem = program ? (await runProgram(program)).message : `there is no program for ${process.platform} ${process.arch}`;
  process.stderr.write(`[anybrowser] Could not share a server with other agents, so this session runs its own: ${problem}\n`);
}

if (env.AGENT_BROWSER_BRIDGE_WORKER === '1') {
  const { runWorker } = await import('./worker.ts');
  await runWorker();
} else {
  const { runLauncher } = await import('./autoUpdate.ts');
  runLauncher();
}
