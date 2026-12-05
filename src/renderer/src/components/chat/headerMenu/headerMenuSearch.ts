export const SEARCH_PATH_SEPARATOR = ' › ';

export type HeaderMenuSide = 'actions' | 'display';

export interface HeaderMenuSearchRow {
  id: string;
  side: HeaderMenuSide;
  labels: string | readonly string[];
  parents?: readonly string[];
}

export interface HeaderMenuSearchPlan {
  searching: boolean;
  visible: ReadonlySet<string>;
  actions: boolean;
  display: boolean;
  empty: boolean;
}

function fold(text: string): string {
  return text.normalize('NFKC').toLowerCase();
}

export function searchTerms(query: string): string[] {
  return fold(query).split(/\s+/u).filter(Boolean);
}

export function isMenuSearching(query: string): boolean {
  return searchTerms(query).length > 0;
}

export function matchesMenuSearch(
  query: string,
  labels: string | readonly string[],
  parents: readonly string[] = [],
): boolean {
  const terms = searchTerms(query);
  if (terms.length === 0) return true;
  const haystack = fold([...parents, ...(typeof labels === 'string' ? [labels] : labels)].join(' '));
  return terms.every((term) => haystack.includes(term));
}

export function searchRowLabel(parents: readonly string[], label: string): string {
  return [...parents, label].join(SEARCH_PATH_SEPARATOR);
}

export const INFO_ROW_ATTR = 'data-header-info';

export function firstSearchMatch<T extends { hasAttribute: (name: string) => boolean }>(items: readonly T[]): T | null {
  return items.find((item) => !item.hasAttribute(INFO_ROW_ATTR)) ?? null;
}

export function planMenuSearch(query: string, rows: readonly HeaderMenuSearchRow[]): HeaderMenuSearchPlan {
  const searching = isMenuSearching(query);
  const matched = searching
    ? rows.filter((row) => matchesMenuSearch(query, row.labels, row.parents))
    : rows;
  const visible = new Set(matched.map((row) => row.id));
  const actions = matched.some((row) => row.side === 'actions');
  const display = matched.some((row) => row.side === 'display');
  return { searching, visible, actions, display, empty: searching && matched.length === 0 };
}
