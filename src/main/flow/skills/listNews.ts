import type { KeptItem, SeenSession } from '../seenCache';

export interface NewsSource<T> {
  key: string;
  limit: number;
  linkOf: (item: T) => string;
  timeOf: (item: T) => number;
}

export function withWaiting<T>(listed: readonly T[], cache: SeenSession, source: NewsSource<T>): T[] {
  const links = new Set(listed.map(source.linkOf));
  const waiting = [...cache.waiting<T>(source.key).values()].filter((item) => !links.has(source.linkOf(item)));
  if (waiting.length === 0) return [...listed];
  const at = (item: T): number => source.timeOf(item) || 0;
  return [...listed, ...waiting].sort((a, b) => at(b) - at(a));
}

export function newsOf<T>(items: readonly T[], cache: SeenSession, { limit, linkOf, timeOf }: NewsSource<T>): T[] {
  const known = items.filter((item) => cache.isKnown(linkOf(item))).map(timeOf).filter(Number.isFinite);
  const newestKnown = known.length > 0 ? Math.max(...known) : Number.NEGATIVE_INFINITY;
  return items.filter((item, index) => !cache.isKnown(linkOf(item))
    && (index < limit || cache.isWaiting(linkOf(item)) || timeOf(item) > newestKnown));
}

export function keptItems<T>(items: readonly T[], sourceOf: (item: T) => string, linkOf: (item: T) => string): Map<string, KeptItem> {
  return new Map(items.map((item) => [linkOf(item).trim(), { source: sourceOf(item), item }]));
}
