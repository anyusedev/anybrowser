import type { ParamsOf } from '@anybrowser/protocol';
import { definedOnly } from './definedOnly.ts';

const STATE_SETTLES_WITHIN_MS = 1_000;
const STATE_CHECK_MS = 50;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const currentWindow = (windowId: number) => chrome.windows.get(windowId, { populate: true });

export async function updateWindow({ windowId, ...update }: ParamsOf<'windows.update'>): Promise<chrome.windows.Window> {
  await chrome.windows.update(windowId, definedOnly(update));
  const deadline = Date.now() + STATE_SETTLES_WITHIN_MS;
  let window = await currentWindow(windowId);
  while (update.state && window.state !== update.state && Date.now() < deadline) {
    await sleep(STATE_CHECK_MS);
    window = await currentWindow(windowId);
  }
  return window;
}
