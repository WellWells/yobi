interface Entry<T> {
  value: T;
  expires: number;
}

const DEFAULT_MAX_ENTRIES = 200;

let enabled = !process.env.VITEST;

export function setReadCachesEnabled(on: boolean): void {
  enabled = on;
  if (!on) for (const cache of caches) cache.clear();
}

const caches = new Set<ReadCache<unknown>>();

export class ReadCache<T> {
  private readonly entries = new Map<string, Entry<T>>();

  constructor(
    private readonly maxEntries = DEFAULT_MAX_ENTRIES,
    private readonly now: () => number = Date.now,
  ) {
    caches.add(this as ReadCache<unknown>);
  }

  get(key: string): T | undefined {
    if (!enabled) return undefined;
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (entry.expires <= this.now()) return undefined;
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number): void {
    if (!enabled || ttlMs <= 0) return;
    this.entries.delete(key);
    this.entries.set(key, { value, expires: this.now() + ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

export interface CachedRead<T> {
  value: T;
  cached: boolean;
}

export interface ReadThroughOptions<T> {
  keep?: (value: T) => boolean;
  copy?: (value: T) => T;
}

export async function readThrough<T>(
  cache: ReadCache<T>,
  key: string,
  ttlMs: number,
  read: () => Promise<T>,
  options: ReadThroughOptions<T> = {},
): Promise<CachedRead<T>> {
  const copy = options.copy ?? ((value: T) => value);
  const kept = cache.get(key);
  if (kept !== undefined) return { value: copy(kept), cached: true };
  const value = await read();
  if (options.keep?.(value) ?? true) cache.set(key, copy(value), ttlMs);
  return { value, cached: false };
}
