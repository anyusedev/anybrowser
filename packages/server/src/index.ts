import { argv, env } from 'node:process';

if (env.AGENT_BROWSER_BRIDGE_WORKER === '1') {
  const { runWorker } = await import('./worker.ts');
  await runWorker();
} else if (argv[2] === 'install') {
  const { install } = await import('@anybrowser/integrations/install/run.ts');
  await install(argv.slice(3));
} else {
  const { runLauncher } = await import('./autoUpdate.ts');
  runLauncher();
}
