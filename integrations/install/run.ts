import { createInterface } from 'node:readline';
import { runInstall, type Terminal } from './command.ts';
import { thisMachine } from './machine.ts';

const isRunByAgent = ({ AI_AGENT, CLAUDECODE }: NodeJS.ProcessEnv) => Boolean(AI_AGENT || CLAUDECODE);

const askInTerminal: Terminal['ask'] = (question) =>
  new Promise((resolve) => {
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    prompt.once('close', () => resolve(undefined));
    prompt.question(question, (answer) => {
      resolve(answer);
      prompt.close();
    });
  });

export async function install(args: string[]) {
  const hasPerson = process.stdin.isTTY && process.stdout.isTTY && !isRunByAgent(process.env);
  process.exitCode = await runInstall(args, thisMachine(), {
    print: (text) => console.log(text),
    ask: hasPerson ? askInTerminal : undefined,
  });
}
