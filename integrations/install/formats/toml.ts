import { parse, stringify } from 'smol-toml';
import { nest, type Format } from './format.ts';

export const toml: Format = {
  parse(text) {
    try {
      return parse(text);
    } catch {
      return undefined;
    }
  },

  insert(text, path, entry) {
    const table = stringify(nest(path, entry));
    return text.trim() ? `${text.trimEnd()}\n\n${table}` : table;
  },

  print: (settings) => stringify(settings).trim(),
};
