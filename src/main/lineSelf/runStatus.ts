import { t } from '../i18n';
import { elapsedText, newStepsStatus, type RunProgressBoard } from '../botChat/runProgress';
import type { BotRunStatusHandle } from '../botChat/types';

export const LINE_SELF_STATUS_MS = 60_000;

export interface LineSelfRunStatusDeps {
  solo: boolean;
  send: (text: string) => Promise<void>;
  getStrings: () => Record<string, string>;
  now?: () => number;
}

export function lineSelfRunStatus(board: RunProgressBoard, deps: LineSelfRunStatusDeps): BotRunStatusHandle {
  const now = deps.now ?? Date.now;
  const startedAt = now();
  let seen: ReadonlySet<number> = new Set();
  let closed = false;
  let sending = Promise.resolve();

  const tick = (): void => {
    if (closed) return;
    const strings = deps.getStrings();
    const activity = board.lastActivityAt();
    const timing = { elapsedMs: now() - startedAt, ...(activity !== undefined ? { idleMs: now() - activity } : {}) };
    let text: string | null = null;
    if (deps.solo) {
      const update = newStepsStatus(board, seen, timing, strings);
      if (update) {
        seen = update.seen;
        text = update.text;
      }
    } else {
      clearInterval(timer);
      text = t(strings, 'bot.progress.longRun', { elapsed: elapsedText(timing.elapsedMs, strings) });
    }
    if (!text) return;
    const out = text;
    sending = sending.then(() => (closed ? undefined : deps.send(out))).catch(() => undefined);
  };

  const timer = setInterval(tick, LINE_SELF_STATUS_MS);
  return {
    close() {
      closed = true;
      clearInterval(timer);
    },
  };
}
