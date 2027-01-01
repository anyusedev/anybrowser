import { ScalarType, type DescEnum, type DescField, type DescMessage, type DescService, type FileRegistry } from '@bufbuild/protobuf';
import { FeatureSet_FieldPresence } from '@bufbuild/protobuf/wkt';
import { markedLifecycle, type Marked } from '../packages/protocol/src/lifecycle.ts';
import { isNewerVersion } from '../packages/server/src/version.ts';

const CONNECTION_MESSAGES = ['anybrowser.bridge.v1.ExtensionMessage', 'anybrowser.bridge.v1.ServerMessage'];

interface Comparison {
  extensionVersion?: string;
  compared: Set<string>;
}

const hasPlannedRemoval = (element: Marked) => Boolean(markedLifecycle(element)?.removedIn);
const isRequired = (field: DescField) => (field.fieldKind === 'scalar' || field.fieldKind === 'enum') && !field.oneof && field.presence === FeatureSet_FieldPresence.IMPLICIT;
const removed = (name: string) => `${name} was removed or renumbered, but the release has no removed_in for it`;

function additionProblems(name: string, element: Marked, { extensionVersion }: Comparison): string[] {
  const since = markedLifecycle(element)?.since;
  if (!since) return [`${name} is new and needs a since`];
  return extensionVersion && !isNewerVersion(since, extensionVersion) ? [`${name} is new but has the since ${since}, and extension ${extensionVersion} does not have it`] : [];
}

function elementType(field: DescField): string {
  if (field.message) return 'message';
  if (field.enum) return 'enum';
  return field.scalar ? ScalarType[field.scalar].toLowerCase() : 'unknown';
}

function wireType(field: DescField): string {
  if (field.fieldKind === 'list') return `repeated ${elementType(field)}`;
  if (field.fieldKind === 'map') return `map from ${ScalarType[field.mapKey].toLowerCase()} to ${elementType(field)}`;
  return elementType(field);
}

function enumChanges(released: DescEnum, next: DescEnum, comparison: Comparison): string[] {
  const nextNumbers = new Set(next.values.map((value) => value.number));
  const releasedNumbers = new Set(released.values.map((value) => value.number));
  return [
    ...released.values.filter((value) => !nextNumbers.has(value.number) && !hasPlannedRemoval(value)).map((value) => removed(`${released.typeName}.${value.name}`)),
    ...next.values.filter((value) => !releasedNumbers.has(value.number)).flatMap((value) => additionProblems(`${next.typeName}.${value.name}`, value, comparison)),
  ];
}

function messageChanges(released: DescMessage, next: DescMessage, comparison: Comparison): string[] {
  const pair = `${released.typeName} ${next.typeName}`;
  if (comparison.compared.has(pair)) return [];
  comparison.compared.add(pair);
  const nextFields = new Map(next.fields.map((field) => [field.number, field]));
  const releasedNumbers = new Set(released.fields.map((field) => field.number));
  const added = next.fields
    .filter((field) => !releasedNumbers.has(field.number))
    .flatMap((field) => {
      const name = `${next.typeName}.${field.name}`;
      const required = isRequired(field) ? [`${name} is new and must be optional, because the release does not send it`] : [];
      return [...required, ...additionProblems(name, field, comparison)];
    });
  return [...released.fields.flatMap((field) => fieldChanges(`${released.typeName}.${field.name}`, field, nextFields.get(field.number), comparison)), ...added];
}

function fieldChanges(name: string, released: DescField, next: DescField | undefined, comparison: Comparison): string[] {
  if (!next) return hasPlannedRemoval(released) ? [] : [removed(name)];
  if (wireType(released) !== wireType(next)) return [`${name} changed from ${wireType(released)} to ${wireType(next)}`];
  if (isRequired(released) !== isRequired(next)) return [`${name} changed from ${isRequired(released) ? 'required to optional' : 'optional to required'}`];
  if (released.message && next.message) return messageChanges(released.message, next.message, comparison);
  if (released.enum && next.enum) return enumChanges(released.enum, next.enum, comparison);
  return [];
}

function serviceChanges(released: DescService, next: DescService | undefined, comparison: Comparison): string[] {
  if (!next) return hasPlannedRemoval(released) ? [] : [removed(released.typeName)];
  const releasedNames = new Set(released.methods.map(({ name }) => name));
  const added = next.methods.filter(({ name }) => !releasedNames.has(name)).flatMap((rpc) => additionProblems(`${next.typeName}/${rpc.name}`, rpc, comparison));
  const kept = released.methods.flatMap((rpc) => {
    const nextRpc = next.methods.find(({ name }) => name === rpc.name);
    if (!nextRpc) return hasPlannedRemoval(rpc) ? [] : [removed(`${released.typeName}/${rpc.name}`)];
    return [...messageChanges(rpc.input, nextRpc.input, comparison), ...messageChanges(rpc.output, nextRpc.output, comparison)];
  });
  return [...kept, ...added];
}

const servicesIn = (api: FileRegistry) => [...api].filter((type) => type.kind === 'service');

export function apiChanges(released: FileRegistry, next: FileRegistry, extensionVersion?: string): string[] {
  const comparison: Comparison = { compared: new Set(), ...(extensionVersion && { extensionVersion }) };
  const connection = CONNECTION_MESSAGES.flatMap((name) => {
    const before = released.getMessage(name);
    const after = next.getMessage(name);
    if (!before) return [];
    return after ? messageChanges(before, after, comparison) : [removed(name)];
  });
  return [
    ...connection,
    ...servicesIn(released).flatMap((service) => serviceChanges(service, next.getService(service.typeName), comparison)),
    ...servicesIn(next)
      .filter(({ typeName }) => !released.getService(typeName))
      .flatMap((service) => additionProblems(service.typeName, service, comparison)),
  ];
}
