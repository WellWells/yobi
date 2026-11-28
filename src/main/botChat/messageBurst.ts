/**
 * Lines one person sends together are one request. Chat apps split what people mean as one
 * message: Telegram sends a comment and the messages forwarded with it as separate updates, and
 * people type a thought across several short lines. Taken one by one, each line would be its own
 * agent run, or, paced, everything after the first would be dropped.
 *
 * So a line waits `BURST_QUIET_MS` for the next one from the same sender in the same chat; each
 * line restarts the wait, up to `BURST_MAX_WAIT_MS` from the first, then the whole burst goes on
 * at once. Lines that come while that sender's last burst is still being worked on wait for it to
 * finish and go on together after it (never two runs on one conversation at once), unless it has
 * run for `BURST_HOLD_MAX_MS`. A burst holds at most `BURST_MAX_LINES` lines: a full one goes on
 * at once and the next line starts another, except while the sender's last one is still worked
 * on — then more lines are a flood and are dropped.
 * The common pattern for chat bots in front of a model: a per-sender debounce of a second or so,
 * short enough to go unnoticed next to a model's answer.
 */
export const BURST_QUIET_MS = 1_500;
export const BURST_MAX_WAIT_MS = 6_000;
export const BURST_MAX_LINES = 10;
export const BURST_HOLD_MAX_MS = 10 * 60_000;

export interface MessageBurst<T> {
  /**
   * Holds a line for `key` (one sender in one chat); the burst goes on when it falls quiet and the
   * sender's last one is done. False = not held: the burst is full.
   */
  add: (key: string, line: T) => boolean;
  /** Drops what still waits, sending nothing: the bot stopped. Returns how many lines were dropped. */
  dispose: () => number;
}

interface Pending<T> {
  lines: T[];
  firstAt: number;
  /** The sender fell quiet: the burst goes on as soon as their last one is done. */
  quiet: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

export function createMessageBurst<T>(
  onBurst: (key: string, lines: T[]) => Promise<void>,
  now: () => number = Date.now,
): MessageBurst<T> {
  const pending = new Map<string, Pending<T>>();
  /** When each sender's burst being worked on started. */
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
      // Gone on once its last burst is done (below), or when that one has hung.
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
        // Lines that fell quiet while this one ran: their turn now.
        release(key);
      });
  };

  /** Restarts the quiet wait for a line just added. */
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
        // Full while the sender's last one is still worked on: a flood, the line is dropped.
        if (working.has(key)) return false;
        // Full: it goes on now, and this line starts the next one.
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
