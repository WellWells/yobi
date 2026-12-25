export const ALSO_NAMED = 'x-also-named';
export const ENUM_ALIASES = 'x-enum-aliases';
export const JOINED_FROM = 'x-joined-from';

export function aliasKey(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[\s_-]+/g, '');
}

export function lookupAlias(table: Readonly<Record<string, unknown>>, word: string): string | null {
  const key = aliasKey(word);
  const hit = Object.entries(table).find(([alias]) => aliasKey(alias) === key)?.[1];
  return typeof hit === 'string' ? hit : null;
}
