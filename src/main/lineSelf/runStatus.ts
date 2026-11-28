import { t } from '../i18n';
import { elapsedText, newStepsStatus, type RunProgressBoard } from '../botChat/runProgress';
import type { BotRunStatusHandle } from '../botChat/types';

/**
 * How a long agent run shows it is alive on LINE PC. Every line sent here is the owner's own message, cannot be edited, and
 * makes every phone in the chat ring, so a short run still sends nothing but its answer. Past a
 * minute:
 * - in the owner's one-person group (no one else reads it) a message each minute with the steps
 *   that ended since the last one and the one running, as the app lists them — none when nothing
 *   ended;
 * - anywhere other people read, one message saying it takes a while, naming no step: a title can
 *   name a private chat or what it said.
 */
export const LINE_SELF_STATUS_MS = 60_000;

export interface LineSelfRunStatusDeps {
  /** Only the owner reads this chat. */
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
    // One at a time, in order; a send that fails costs only that update.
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
