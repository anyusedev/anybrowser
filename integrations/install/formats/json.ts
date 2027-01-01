import { findNodeAtLocation, getNodeValue, parseTree, type Node, type ParseError } from 'jsonc-parser';
import { isObject, nest, type Format } from './format.ts';

const startWith = (text: string) => (text.trim() ? text : '{}\n');

function parseRoot(text: string): Node | undefined {
  const errors: ParseError[] = [];
  const root = parseTree(startWith(text), errors, { allowTrailingComma: true });
  return errors.length === 0 && root?.type === 'object' ? root : undefined;
}

function insertFirst(text: string, parent: Node, depth: number, key: string, value: unknown): string {
  const indent = /\n([ \t]+)\S/.exec(text)?.[1] ?? '  ';
  const start = parent.offset + 1;
  const isEmpty = !parent.children?.length;
  const isOneLine = !text.slice(start, parent.offset + parent.length).includes('\n');
  const property = `${JSON.stringify(key)}: ${JSON.stringify(value, null, indent)}`;
  const lines = property.split('\n').map((line) => `\n${indent.repeat(depth)}${line}`);
  const ending = isEmpty ? (isOneLine ? `\n${indent.repeat(depth - 1)}` : '') : ',';
  return text.slice(0, start) + lines.join('') + ending + text.slice(start);
}

export const json: Format = {
  parse(text) {
    const root = parseRoot(text);
    const settings: unknown = root && getNodeValue(root);
    return isObject(settings) ? settings : undefined;
  },

  insert(text, path, entry) {
    const root = parseRoot(text);
    if (!root) return undefined;
    const missingFrom = path.findIndex((_key, index) => !findNodeAtLocation(root, path.slice(0, index + 1)));
    if (missingFrom === -1) return undefined;
    const parent = findNodeAtLocation(root, path.slice(0, missingFrom));
    if (parent?.type !== 'object') return undefined;
    return insertFirst(startWith(text), parent, missingFrom + 1, path[missingFrom]!, nest(path.slice(missingFrom + 1), entry));
  },

  print: (settings) => JSON.stringify(settings, null, 2),
};
