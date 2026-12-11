import * as fs from 'node:fs/promises';

const RENAME_LOCKED_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RENAME_RETRY_DELAYS_MS = [100, 250, 500, 1_000, 2_000, 3_000, 4_000, 5_000];

export function isRenameLocked(err: unknown): boolean {
  return RENAME_LOCKED_CODES.has((err as NodeJS.ErrnoException).code ?? '');
}

export async function renameWhenUnlocked(
  from: string,
  to: string,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  delaysMs: readonly number[] = RENAME_RETRY_DELAYS_MS,
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(from, to);
      return;
    } catch (err) {
      const delay = delaysMs[attempt];
      if (!isRenameLocked(err) || delay === undefined) throw err;
      await sleep(delay);
    }
  }
}
