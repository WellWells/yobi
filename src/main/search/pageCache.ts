import { isPublicWebOnly } from '../net/publicWebScope';
import type { SourceDoc } from './types';

export type ReadPage = Omit<SourceDoc, 'id'>;

const PAGE_TTL_MS = 5 * 60_000;

const MAX_ENTRIES = 100;

const MAX_TOTAL_CHARS = 4_000_000;

type Entry =
  | { page: ReadPage; expiresAt: number }
  | { failure: string; expiresAt: number };

const entries = new Map<string, Entry>();
let totalChars = 0;

function keyOf(url: string): string {
  return `${isPublicWebOnly() ? 'public' : 'desktop'} ${url}`;
}

export function recalledPage(url: string): Entry | undefined {
  const key = keyOf(url);
  const entry = entries.get(key);
  if (!entry) return undefined;
  forget(key);
  if (Date.now() >= entry.expiresAt) return undefined;
  remember(key, entry);
  return entry;
}

export function rememberPage(url: string, page: ReadPage): void {
  if (page.text.length > MAX_TOTAL_CHARS) return;
  remember(keyOf(url), { page, expiresAt: Date.now() + PAGE_TTL_MS });
}

export function rememberFailure(url: string, failure: string): void {
  remember(keyOf(url), { failure, expiresAt: Date.now() + PAGE_TTL_MS });
}

export function clearPageCache(): void {
  entries.clear();
  totalChars = 0;
}

function charsOf(entry: Entry): number {
  return 'page' in entry ? entry.page.text.length : 0;
}

function forget(key: string): void {
  const entry = entries.get(key);
  if (!entry) return;
  totalChars -= charsOf(entry);
  entries.delete(key);
}

function remember(key: string, entry: Entry): void {
  forget(key);
  entries.set(key, entry);
  totalChars += charsOf(entry);
  while (entries.size > MAX_ENTRIES || totalChars > MAX_TOTAL_CHARS) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    forget(oldest);
  }
}
