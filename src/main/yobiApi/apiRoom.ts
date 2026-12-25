export const STRANGERS_AT_ONCE = 64;
export const PAGE_FILES_AT_ONCE = 512;
export const KEY_AT_ONCE = 128;

export class ApiRoom {
  private readonly taken = new Map<string, number>();

  enter(who: string, max: number): (() => void) | null {
    const now = this.taken.get(who) ?? 0;
    if (now >= max) return null;
    this.taken.set(who, now + 1);
    let inside = true;
    return () => {
      if (!inside) return;
      inside = false;
      const left = (this.taken.get(who) ?? 1) - 1;
      if (left > 0) this.taken.set(who, left);
      else this.taken.delete(who);
    };
  }
}

const LINES_A_MINUTE = 10;
const MINUTE_MS = 60_000;

export function brakedLog(log: (line: string) => void, now: () => number = Date.now): (line: string) => void {
  let since = -Infinity;
  let written = 0;
  let left = 0;
  return (line) => {
    if (now() - since >= MINUTE_MS) {
      const missing = left;
      [since, written, left] = [now(), missing ? 1 : 0, 0];
      if (missing) log(`[yobi-api] ${missing} more lines like these were left out`);
    }
    written += 1;
    if (written <= LINES_A_MINUTE) log(line);
    else left += 1;
  };
}
