export const BURST_QUIET_MS = 1_500;
export const BURST_MAX_WAIT_MS = 6_000;
export const BURST_MAX_LINES = 10;
export const BURST_HOLD_MAX_MS = 10 * 60_000;

export interface MessageBurst<T> {
  add: (key: string, line: T) => boolean;
  drop: (key: string) => boolean;
  cut: (key: string) => void;
  dispose: () => number;
}

interface Pending<T> {
  lines: T[];
  firstAt: number;
  quiet: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

export function createMessageBurst<T>(
  onBurst: (key: string, lines: T[]) => Promise<void>,
  now: () => number = Date.now,
): MessageBurst<T> {
  const pending = new Map<string, Pending<T>>();
  const working = new Map<string, number>();
  let disposed = false;

  const release = (key: string): void => {
    const held = pending.get(key);
    if (!held || !held.quiet || disposed) return;
    clearTimeout(held.timer);
    held.timer = undefined;
    const since = working.get(key);
    if (since !== undefined) {
      const left = since + BURST_HOLD_MAX_MS - now();
      if (left > 0) {
        held.timer = setTimeout(() => release(key), left);
        return;
      }
    }
    pending.delete(key);
    const started = now();
    working.set(key, started);
    void onBurst(key, held.lines)
      .catch(() => undefined)
      .finally(() => {
        if (working.get(key) !== started) return;
        working.delete(key);
        release(key);
      });
  };

  const schedule = (key: string, held: Pending<T>): void => {
    clearTimeout(held.timer);
    held.quiet = false;
    const wait = Math.max(0, Math.min(BURST_QUIET_MS, held.firstAt + BURST_MAX_WAIT_MS - now()));
    held.timer = setTimeout(() => {
      held.quiet = true;
      release(key);
    }, wait);
  };

  return {
    add: (key, line) => {
      if (disposed) return false;
      let held = pending.get(key);
      if (held && held.lines.length >= BURST_MAX_LINES) {
        if (working.has(key)) return false;
        held.quiet = true;
        release(key);
        held = pending.get(key);
      }
      const entry: Pending<T> = held ?? { lines: [], firstAt: now(), quiet: false };
      entry.lines.push(line);
      pending.set(key, entry);
      schedule(key, entry);
      return true;
    },
    drop: (key) => {
      working.delete(key);
      const held = pending.get(key);
      if (!held) return false;
      clearTimeout(held.timer);
      pending.delete(key);
      return true;
    },
    cut: (key) => {
      const held = pending.get(key);
      if (!held) return;
      held.quiet = true;
      working.delete(key);
      release(key);
    },
    dispose: () => {
      disposed = true;
      let dropped = 0;
      for (const held of pending.values()) {
        clearTimeout(held.timer);
        dropped += held.lines.length;
      }
      pending.clear();
      working.clear();
      return dropped;
    },
  };
}
