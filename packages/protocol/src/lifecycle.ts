import { getExtension, hasExtension, type DescEnumValue, type DescField, type DescMessage, type DescMethod, type DescService } from '@bufbuild/protobuf';
import { SUPPORTED_RELEASES } from './constants.ts';
import { enum_value, field, method, service, type Lifecycle } from './gen/anybrowser/lifecycle/v1/lifecycle_pb.ts';

export type Marked = DescService | DescMethod | DescField | DescEnumValue;
type Release = [number, number, number];

export function markedLifecycle(element: Marked): Lifecycle | undefined {
  switch (element.kind) {
    case 'service':
      return optionOf(element.proto.options, service);
    case 'rpc':
      return optionOf(element.proto.options, method);
    case 'field':
      return optionOf(element.proto.options, field);
    case 'enum_value':
      return optionOf(element.proto.options, enum_value);
  }
}

function optionOf<E extends typeof service | typeof method | typeof field | typeof enum_value>(
  options: Marked['proto']['options'],
  extension: E,
): Lifecycle | undefined {
  return options && hasExtension(options as never, extension as never) ? (getExtension(options as never, extension as never) as Lifecycle) : undefined;
}

function releaseOf(version: string): Release | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

const compare = (a: Release, b: Release) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

export function laterRelease(a: string, b: string): string {
  const [first, second] = [releaseOf(a), releaseOf(b)];
  return first && second && compare(first, second) < 0 ? b : a;
}

export function isInRelease(element: Marked, version: string): boolean {
  const release = releaseOf(version);
  const lifecycle = markedLifecycle(element);
  if (!release || !lifecycle) return true;
  const since = releaseOf(lifecycle.since);
  const removedIn = releaseOf(lifecycle.removedIn);
  return (!since || compare(release, since) >= 0) && (!removedIn || compare(release, removedIn) < 0);
}

const staysLongEnough = (deprecated: Release, removed: Release) => removed[0] > deprecated[0] || (removed[0] === deprecated[0] && removed[1] - deprecated[1] >= SUPPORTED_RELEASES);

function problemsOf(element: Marked, name: string, inheritedSince: string | undefined, currentVersion: string): string[] {
  const lifecycle = markedLifecycle(element);
  const deprecated = element.proto.options?.deprecated ?? false;
  if (!lifecycle?.deprecatedSince && deprecated) return [`${name} is deprecated but has no deprecated_since`];
  if (!lifecycle) return [];
  const problems = (['since', 'deprecatedSince', 'removedIn'] as const)
    .filter((key) => lifecycle[key] && !releaseOf(lifecycle[key]))
    .map((key) => `${name} has "${lifecycle[key]}", which is not a version like 1.2.3`);
  if (problems.length) return problems;
  const since = releaseOf(lifecycle.since || inheritedSince || '');
  const deprecatedSince = releaseOf(lifecycle.deprecatedSince);
  const removedIn = releaseOf(lifecycle.removedIn);
  if (deprecatedSince && !deprecated) problems.push(`${name} has deprecated_since but not deprecated = true`);
  if (since && deprecatedSince && compare(deprecatedSince, since) <= 0) problems.push(`${name} is deprecated before it was added`);
  if (removedIn && !deprecatedSince) problems.push(`${name} has removed_in but no deprecated_since`);
  if (removedIn && deprecatedSince && !staysLongEnough(deprecatedSince, removedIn)) problems.push(`${name} must stay deprecated for at least ${SUPPORTED_RELEASES} minor releases`);
  const current = releaseOf(currentVersion);
  for (const key of ['since', 'deprecatedSince'] as const) {
    const marked = releaseOf(lifecycle[key]);
    if (marked && current && compare(marked, current) > 0) problems.push(`${name} says ${lifecycle[key]}, but the next release is ${currentVersion}`);
  }
  if (removedIn && current && compare(current, removedIn) >= 0) problems.push(`${name} was due to be removed in ${lifecycle.removedIn}`);
  return problems;
}

function messageElements(message: DescMessage, seen: Set<string>): [Marked, string][] {
  if (seen.has(message.typeName) || message.typeName.startsWith('google.')) return [];
  seen.add(message.typeName);
  return message.fields.flatMap((member) => {
    const nested = member.message ? messageElements(member.message, seen) : [];
    const values = member.enum && !seen.has(member.enum.typeName) ? member.enum.values.map((value): [Marked, string] => [value, `${member.enum!.typeName}.${value.name}`]) : [];
    if (member.enum) seen.add(member.enum.typeName);
    return [[member, `${message.typeName}.${member.name}`] as [Marked, string], ...nested, ...values];
  });
}

export function lifecycleProblems(services: readonly DescService[], currentVersion: string): string[] {
  const seen = new Set<string>();
  return services.flatMap((api) => {
    const since = markedLifecycle(api)?.since;
    const missing = since ? [] : [`${api.typeName} has no since`];
    const methods = api.methods.flatMap((rpc) => problemsOf(rpc, `${api.typeName}/${rpc.name}`, since, currentVersion));
    const members = api.methods
      .flatMap((rpc) => [...messageElements(rpc.input, seen), ...messageElements(rpc.output, seen)])
      .flatMap(([element, name]) => problemsOf(element, name, since, currentVersion));
    return [...missing, ...problemsOf(api, api.typeName, undefined, currentVersion), ...methods, ...members];
  });
}
