import { connectRemoteDebugger, type Packet, type RemoteDebugger } from './remoteDebugging.ts';

interface PageTarget {
  url: string;
  consoleActor: string;
}

async function openTargets(remote: RemoteDebugger, addonId: string): Promise<PageTarget[]> {
  const { addons } = await remote.request({ to: 'root', type: 'listAddons' });
  const addon = (addons as { id: string; actor: string }[]).find(({ id }) => id === addonId);
  if (!addon) throw new Error(`Firefox has no add-on ${addonId}.`);
  const { actor } = await remote.request({ to: addon.actor, type: 'getWatcher', isServerTargetSwitchingEnabled: true });
  const watcher = actor as string;
  const targets: PageTarget[] = [];
  let packet: Packet = await remote.request({ to: watcher, type: 'watchTargets', targetType: 'frame' });
  while (packet.type !== undefined) {
    if (packet.type === 'target-available-form') targets.push(packet.target as PageTarget);
    packet = await remote.next(watcher);
  }
  return targets;
}

export async function evaluateInExtensionPage<T>(port: number, addonId: string, url: string, expression: string): Promise<T> {
  const remote = await connectRemoteDebugger(port);
  try {
    const targets = await openTargets(remote, addonId);
    const page = targets.find((target) => target.url === url);
    if (!page) throw new Error(`Firefox has no extension page open at ${url}, only ${targets.map((target) => target.url).join(', ')}.`);
    await remote.request({ to: page.consoleActor, type: 'evaluateJSAsync', text: `JSON.stringify(${expression}) ?? 'null'` });
    let evaluated = await remote.next(page.consoleActor);
    while (evaluated.type !== 'evaluationResult') evaluated = await remote.next(page.consoleActor);
    if (evaluated.hasException) throw new Error(`${url} threw: ${String(evaluated.exceptionMessage)}`);
    if (typeof evaluated.result !== 'string') throw new Error(`${url} returned more than Firefox sends at once.`);
    return JSON.parse(evaluated.result) as T;
  } finally {
    remote.close();
  }
}
