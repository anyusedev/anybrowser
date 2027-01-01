import { ScalarType, type DescEnum, type DescField, type DescMessage, type FileRegistry } from '@bufbuild/protobuf';
import { FeatureSet_FieldPresence } from '@bufbuild/protobuf/wkt';

const CONNECTION_MESSAGES = ['anybrowser.bridge.v1.ExtensionMessage', 'anybrowser.bridge.v1.ServerMessage'];

interface Marked {
  proto: { options?: { deprecated?: boolean } };
}

const isDeprecated = (element: Marked) => element.proto.options?.deprecated ?? false;
const isRequired = (field: DescField) => (field.fieldKind === 'scalar' || field.fieldKind === 'enum') && !field.oneof && field.presence === FeatureSet_FieldPresence.IMPLICIT;
const removed = (name: string) => `${name} was removed or renumbered without being deprecated in the release`;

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

function enumChanges(released: DescEnum, next: DescEnum): string[] {
  const numbers = new Set(next.values.map((value) => value.number));
  return released.values.filter((value) => !numbers.has(value.number) && !isDeprecated(value)).map((value) => removed(`${released.typeName}.${value.name}`));
}

function messageChanges(released: DescMessage, next: DescMessage, compared: Set<string>): string[] {
  const pair = `${released.typeName} ${next.typeName}`;
  if (compared.has(pair)) return [];
  compared.add(pair);
  const nextFields = new Map(next.fields.map((field) => [field.number, field]));
  const releasedNumbers = new Set(released.fields.map((field) => field.number));
  const added = next.fields
    .filter((field) => !releasedNumbers.has(field.number) && isRequired(field))
    .map((field) => `${next.typeName}.${field.name} is new and must be optional, because the release does not send it`);
  return [...released.fields.flatMap((field) => fieldChanges(`${released.typeName}.${field.name}`, field, nextFields.get(field.number), compared)), ...added];
}

function fieldChanges(name: string, released: DescField, next: DescField | undefined, compared: Set<string>): string[] {
  if (!next) return isDeprecated(released) ? [] : [removed(name)];
  if (wireType(released) !== wireType(next)) return [`${name} changed from ${wireType(released)} to ${wireType(next)}`];
  if (isRequired(released) !== isRequired(next)) return [`${name} changed from ${isRequired(released) ? 'required to optional' : 'optional to required'}`];
  if (released.message && next.message) return messageChanges(released.message, next.message, compared);
  if (released.enum && next.enum) return enumChanges(released.enum, next.enum);
  return [];
}

export function apiChanges(released: FileRegistry, next: FileRegistry): string[] {
  const compared = new Set<string>();
  const connection = CONNECTION_MESSAGES.flatMap((name) => {
    const before = released.getMessage(name);
    const after = next.getMessage(name);
    if (!before) return [];
    return after ? messageChanges(before, after, compared) : [removed(name)];
  });
  const services = [...released].flatMap((service) => {
    if (service.kind !== 'service') return [];
    const nextService = next.getService(service.typeName);
    if (!nextService) return isDeprecated(service) ? [] : [removed(service.typeName)];
    return service.methods.flatMap((method) => {
      const name = `${service.typeName}/${method.name}`;
      const nextMethod = nextService.methods.find((candidate) => candidate.name === method.name);
      if (!nextMethod) return isDeprecated(service) || isDeprecated(method) ? [] : [removed(name)];
      return [...messageChanges(method.input, nextMethod.input, compared), ...messageChanges(method.output, nextMethod.output, compared)];
    });
  });
  return [...connection, ...services];
}
