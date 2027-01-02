import { argv, env } from 'node:process';
import { NO_UPDATE_ARGUMENT } from '@anybrowser/protocol/constants';
import { findProgram, runProgram, SHARED_ENV } from './program.ts';

const isInstalling = argv[2] === 'install';
const updatesItself = !argv.includes(NO_UPDATE_ARGUMENT);

if (env[SHARED_ENV] === '1' && !isInstalling && updatesItself) {
  const program = findProgram();
  const problem = program ? (await runProgram(program)).message : `there is no program for ${process.platform} ${process.arch}`;
  process.stderr.write(`[anybrowser] Could not share a server with other agents, so this session runs its own: ${problem}\n`);
}

if (env.AGENT_BROWSER_BRIDGE_WORKER === '1') {
  const { runWorker } = await import('./worker.ts');
  await runWorker();
} else if (isInstalling) {
  const { install } = await import('@anybrowser/integrations/install/run.ts');
  await install(argv.slice(3));
} else {
  const { runLauncher } = await import('./autoUpdate.ts');
  runLauncher({ updatesItself });
}
