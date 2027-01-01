import { isMap, isScalar, parseDocument, stringify, type Document, type Pair, type Scalar, type YAMLMap } from 'yaml';
import { isObject, nest, type Format } from './format.ts';

type Root = YAMLMap<Scalar, unknown>;

const indentLines = (text: string, indent: string) => text.trimEnd().split('\n').map((line) => indent + line).join('\n');

const pairFor = (root: Root, key: string): Pair<Scalar, unknown> | undefined => root.items.find((pair) => pair.key.value === key);

const isEmptyValue = (value: unknown) => (isScalar(value) && value.value === null) || (isMap(value) && value.items.length === 0);

function insertInto(text: string, document: Document, [group, ...rest]: string[], entry: object): string | undefined {
  const added = nest(rest, entry);
  const servers = isMap(document.contents) ? pairFor(document.contents as Root, group!)?.value : undefined;
  if (servers === undefined) {
    const block = stringify(nest([group!], added));
    return text.trim() ? `${text.trimEnd()}\n\n${block}` : block;
  }
  if (isEmptyValue(servers)) {
    const [start, end] = (servers as Scalar | YAMLMap).range!;
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = text.indexOf('\n', start);
    const comment = lineEnd === -1 ? text.slice(end) : text.slice(end, lineEnd);
    const line = (text.slice(lineStart, start) + comment).trimEnd();
    return `${text.slice(0, lineStart)}${line}\n${indentLines(stringify(added), '  ')}${lineEnd === -1 ? '\n' : text.slice(lineEnd)}`;
  }
  if (!isMap(servers) || servers.flow) return undefined;
  const start = (servers.items[0]!.key as Scalar).range![0];
  const indent = text.slice(text.lastIndexOf('\n', start - 1) + 1, start);
  return `${text.slice(0, start)}${indentLines(stringify(added), indent).slice(indent.length)}\n${indent}${text.slice(start)}`;
}

export const yaml: Format = {
  parse(text) {
    const document = parseDocument(text);
    if (document.errors.length > 0) return undefined;
    const settings: unknown = document.toJS() ?? {};
    return isObject(settings) ? settings : undefined;
  },

  insert: (text, path, entry) => insertInto(text, parseDocument(text), path, entry),

  print: (settings) => stringify(settings).trim(),
};
