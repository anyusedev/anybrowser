import type { Page } from 'playwright';
import { extensionIsBefore } from './harness.ts';

interface DomNode {
  nodeId: number;
  nodeName: string;
  attributes?: string[];
  children?: DomNode[];
  shadowRoots?: DomNode[];
}

export const POPOVER = extensionIsBefore('0.8.0') ? 'agent-browser-bridge-ask' : 'anybrowser-ask';
const ARMED_AFTER_MS = 500;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function findNode(node: DomNode, matches: (node: DomNode) => boolean): DomNode | undefined {
  if (matches(node)) return node;
  for (const child of [...(node.shadowRoots ?? []), ...(node.children ?? [])]) {
    const found = findNode(child, matches);
    if (found) return found;
  }
  return undefined;
}

const classOf = (node: DomNode) => {
  const attributes = node.attributes ?? [];
  const at = attributes.indexOf('class');
  return at === -1 ? undefined : attributes[at + 1];
};

export async function popoverText(page: Page): Promise<string> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as { root: DomNode };
    const card = findNode(root, (node) => node.nodeName === 'SECTION' && classOf(node) === 'card');
    if (!card) throw new Error('No popover card');
    const { outerHTML } = await cdp.send('DOM.getOuterHTML', { nodeId: card.nodeId });
    return outerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  } finally {
    await cdp.detach();
  }
}

export async function buttonCentre(page: Page, className: string) {
  await page.locator(POPOVER).waitFor({ state: 'attached' });
  await sleep(ARMED_AFTER_MS);
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as { root: DomNode };
    const button = findNode(root, (node) => node.nodeName === 'BUTTON' && classOf(node) === className);
    if (!button) throw new Error(`No ${className} button in the popover`);
    const { model } = (await cdp.send('DOM.getBoxModel', { nodeId: button.nodeId })) as { model: { content: number[] } };
    const [left, top, , , right, bottom] = model.content as [number, number, number, number, number, number];
    return { x: (left + right) / 2, y: (top + bottom) / 2 };
  } finally {
    await cdp.detach();
  }
}

export async function clickButton(page: Page, className: string) {
  const { x, y } = await buttonCentre(page, className);
  await page.mouse.click(x, y);
}
