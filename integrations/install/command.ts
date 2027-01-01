import { CHROME_WEB_STORE_URL } from '@anybrowser/protocol';
import { antigravity } from '../antigravity/install.ts';
import { claudeCode } from '../claude-code/install.ts';
import { claudeDesktop } from '../claude-desktop/install.ts';
import { cline } from '../cline/install.ts';
import { codex } from '../codex/install.ts';
import { cursor } from '../cursor/install.ts';
import { geminiCli } from '../gemini-cli/install.ts';
import { hermes } from '../hermes/install.ts';
import { kilo } from '../kilo/install.ts';
import { kimi } from '../kimi/install.ts';
import { openclaw } from '../openclaw/install.ts';
import { opencode } from '../opencode/install.ts';
import { pi } from '../pi/install.ts';
import { qwen } from '../qwen/install.ts';
import { vscode } from '../vscode/install.ts';
import { installCommand } from '../launch.ts';
import type { Agent, Outcome } from './agent.ts';
import type { Machine } from './machine.ts';

export const agents: Agent[] = [
  claudeCode,
  claudeDesktop,
  codex,
  cursor,
  vscode,
  opencode,
  hermes,
  openclaw,
  pi,
  antigravity,
  cline,
  kilo,
  qwen,
  kimi,
  geminiCli,
];

export interface Terminal {
  print(text: string): void;
  ask?(question: string): Promise<string | undefined>;
}

const agentList = (listed: Agent[]) => {
  const width = Math.max(...listed.map(({ id }) => id.length));
  return listed.map(({ id, label }) => `  ${id.padEnd(width)}  ${label}`).join('\n');
};

const usage = `Adds the anybrowser MCP server to the agents you name.

  ${installCommand} <agent>...   set up these agents
  ${installCommand} --all        set up every agent found on this computer
  ${installCommand}              choose from a list

Agents:
${agentList(agents)}`;

const describe = (label: string, outcome: Outcome) => {
  if (outcome.status === 'added') return `✓ ${label}: added to ${outcome.where}`;
  if (outcome.status === 'present') return `✓ ${label}: already set up, as ${outcome.as}`;
  return `✗ ${label}: ${outcome.reason}`;
};

const attempt = (agent: Agent, machine: Machine): Outcome => {
  try {
    return agent.install(machine);
  } catch (error) {
    return { status: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
};

function choose(answer: string, found: Agent[]): Agent[] | undefined {
  const words = answer.split(/[\s,]+/).filter(Boolean);
  if (words.length === 0) return found;
  const chosen = words.map((word) => found[Number(word) - 1] ?? found.find(({ id }) => id === word.toLowerCase()));
  return chosen.every((agent) => agent !== undefined) ? chosen : undefined;
}

async function chooseFromList(found: Agent[], ask: NonNullable<Terminal['ask']>): Promise<Agent[]> {
  const list = found.map(({ label }, index) => `  ${index + 1}. ${label}`).join('\n');
  let question = `Agents found on this computer:\n${list}\n\nWhich should use anybrowser? Press Enter for all, or type numbers such as "1 3": `;
  for (;;) {
    const answer = await ask(question);
    if (answer === undefined) return [];
    const chosen = choose(answer, found);
    if (chosen) return chosen;
    question = `Type numbers from 1 to ${found.length}, or press Enter for all: `;
  }
}

function setUp(chosen: Agent[], machine: Machine, print: Terminal['print']): number {
  const results = [...new Set(chosen)].map((agent) => ({ agent, outcome: attempt(agent, machine) }));
  for (const { agent, outcome } of results) print(describe(agent.label, outcome));
  const added = results.filter(({ outcome }) => outcome.status === 'added');
  const failed = results.filter(({ outcome }) => outcome.status === 'failed').map(({ agent }) => agent);
  for (const byHand of new Set(failed.map((agent) => agent.byHand))) {
    const labels = failed.filter((agent) => agent.byHand === byHand).map(({ label }) => label);
    print(`\nTo set up ${labels.join(', ')} by hand, add this to its settings:\n${byHand}`);
  }
  if (added.length > 0) {
    print(`\nRestart ${added.map(({ agent }) => agent.label).join(', ')} or start a new session to load the browser tools.`);
    print(`If your browser does not have the anybrowser extension yet, add it from ${CHROME_WEB_STORE_URL}`);
  }
  return failed.length > 0 ? 1 : 0;
}

export async function runInstall(args: string[], machine: Machine, { print, ask }: Terminal): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    print(usage);
    return 0;
  }
  const unknown = args.filter((arg) => arg !== '--all' && !agents.some(({ id }) => id === arg));
  if (unknown.length > 0) {
    print(`Unknown agent or option: ${unknown.join(', ')}\n\n${usage}`);
    return 1;
  }
  const named = agents.filter(({ id }) => args.includes(id));
  if (named.length > 0 && !args.includes('--all')) return setUp(named, machine, print);

  const found = agents.filter((agent) => agent.isFound(machine));
  if (found.length === 0) {
    print(`None of the agents this command knows were found on this computer.\n\n${usage}`);
    return 1;
  }
  if (args.includes('--all')) return setUp([...found, ...named], machine, print);
  if (!ask) {
    print(`Nothing was changed. Run this again with the agents to set up, such as:\n\n  ${installCommand} ${found[0]!.id}\n\nFound on this computer:\n${agentList(found)}`);
    return 1;
  }
  const chosen = await chooseFromList(found, ask);
  if (chosen.length === 0) {
    print('\nNothing was changed.');
    return 1;
  }
  return setUp(chosen, machine, print);
}
