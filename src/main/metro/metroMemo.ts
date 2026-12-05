import type { MetroMemo } from './metroTypes';

const SWEEP_AT = 400;

export function createMetroMemo(now: () => number = Date.now): MetroMemo {
  const held = new Map<string, { value: unknown; until: number }>();
  const inflight = new Map<string, Promise<unknown>>();

  function sweep(): void {
    const time = now();
    for (const [key, entry] of held) if (entry.until <= time) held.delete(key);
  }

  return async <T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> => {
    const entry = held.get(key);
    if (entry && entry.until > now()) return entry.value as T;
    const pending = inflight.get(key);
    if (pending) return pending as Promise<T>;
    const started = load()
      .then((value) => {
        if (held.size >= SWEEP_AT) sweep();
        held.set(key, { value, until: now() + ttlMs });
        return value;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, started);
    return started;
  };
}
