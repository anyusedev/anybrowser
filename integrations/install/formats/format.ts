export type Settings = Record<string, unknown>;

export interface Format {
  parse(text: string): Settings | undefined;
  insert(text: string, path: string[], entry: object): string | undefined;
  print(settings: Settings): string;
}

export const isObject = (value: unknown): value is Settings => typeof value === 'object' && value !== null && !Array.isArray(value);

export const nest = (path: string[], value: unknown): Settings =>
  path.reduceRight<unknown>((inner, key) => ({ [key]: inner }), value) as Settings;
