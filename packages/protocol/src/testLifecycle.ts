import { clearExtension, create, getExtension, hasExtension, setExtension, type DescField } from '@bufbuild/protobuf';
import { EnumValueOptionsSchema, FieldOptionsSchema, MethodOptionsSchema, ServiceOptionsSchema } from '@bufbuild/protobuf/wkt';
import { apiRpcs, apiServicesNewestFirst, rpcNameOf } from './api.ts';
import { enum_value, field, LifecycleSchema, method, service } from './gen/anybrowser/lifecycle/v1/lifecycle_pb.ts';
import type { Marked } from './lifecycle.ts';

export interface Marks {
  since?: string;
  removedIn?: string;
}

const optionsOf = {
  service: { schema: ServiceOptionsSchema, extension: service },
  rpc: { schema: MethodOptionsSchema, extension: method },
  field: { schema: FieldOptionsSchema, extension: field },
  enum_value: { schema: EnumValueOptionsSchema, extension: enum_value },
} as const;

function findElement(path: string): Marked {
  const [name, fieldName, valueName] = path.split(' ');
  const rpc = apiRpcs.find((candidate) => rpcNameOf(candidate) === name);
  const found = rpc ?? apiServicesNewestFirst.find(({ typeName }) => typeName === name);
  if (!fieldName) return required(found, path);
  const fields: DescField[] = [...required(rpc, path).input.fields, ...rpc!.output.fields, ...rpc!.output.fields.flatMap((output) => output.message?.fields ?? [])];
  const member = required(fields.find(({ jsonName }) => jsonName === fieldName), path);
  return valueName ? required(member.enum?.values.find((value) => value.name.endsWith(`_${valueName}`)), path) : member;
}

function required<T>(found: T | undefined, path: string): T {
  if (found === undefined) throw new Error(`The API has no ${path}`);
  return found;
}

export function withLifecycle(marks: Record<string, Marks>): () => void {
  const restore = Object.entries(marks).map(([path, lifecycle]) => {
    const { proto, kind } = findElement(path);
    const { schema, extension } = optionsOf[kind];
    const holder = proto as { options?: unknown };
    const options = (holder.options ??= create(schema as typeof FieldOptionsSchema)) as Parameters<typeof setExtension<typeof field>>[0];
    const option = extension as typeof field;
    const previous = hasExtension(options, option) ? getExtension(options, option) : undefined;
    setExtension(options, option, create(LifecycleSchema, lifecycle));
    return () => (previous ? setExtension(options, option, previous) : clearExtension(options, option));
  });
  return () => restore.forEach((undo) => undo());
}
