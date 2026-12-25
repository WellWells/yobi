export function splitTerms(raw: string | undefined): string[] {
  return (raw ?? '').split(/[,，、]/).map((term) => term.trim()).filter((term) => term.replace(/["“”]/g, '').trim());
}

export function splitSymbols(raw: string | undefined): string[] {
  return (raw ?? '').split(/[\n,，、]+/).map((symbol) => symbol.trim()).filter(Boolean);
}

export const MAIL_FETCH_MAX_SEARCHES = 12;

export function mailFetchSearchCount(config: Record<string, string>): number {
  return Math.max(1, splitTerms(config.from).length) * Math.max(1, splitTerms(config.keywords).length);
}
