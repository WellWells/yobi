import type { TelegramReplyTarget } from '../../shared/types';
import type { AgentRunWatch } from '../chat/agentCommand';
import { createRunProgressBoard, lineUnderClock, privateRunStatus, sharedRunStatus, type RunProgressBoard } from '../botChat/runProgress';
import { queuedMessageProgress } from './progressMessage';
import type { TelegramMessagingContext } from './messaging';

/**
 * The "queued" acknowledgement of an agent run (or a /search), rewritten while it works: how long
 * it has been and, in the asker's private chat, the run's steps as the app lists them; in a group
 * a count only (`botChat/runProgress.ts`). "typing…" stays on the whole time: Telegram drops it
 * after about five seconds, so it is sent again before then. The clock line moves on its own, so a
 * long step does not read as a hung bot.
 */

/**
 * Rewrites at most this often: well under a private chat's ~1 message/s, and a group's 20/min
 * shared with everything else the bot sends there. A 429 still holds the next edit for Telegram's
 * `retry_after` (`progressMessage.ts`).
 */
export const STATUS_EDIT_MS = { private: 2_500, group: 6_000 } as const;
/**
 * The clock line moves at least this often with nothing else happening, so a working run never
 * looks stuck.
 */
export const STATUS_TICK_MS = { private: 5_000, group: 10_000 } as const;
/** "typing…" lasts about 5 s on Telegram's side; sent again before it lapses (less often in a group). */
export const TYPING_RENEW_MS = { private: 4_500, group: 9_000 } as const;
/** Stops renewing "typing…" after this many refusals in a row (blocked, kicked, rate-limited). */
const TYPING_MAX_FAILURES = 3;

/** The asker's private chat, or one others read too. */
export type TelegramChatKind = keyof typeof STATUS_TICK_MS;

export interface TelegramRunStatus {
  /** A progress line from a run that has no steps to show (`/search`, a picture). */
  text: (line: string) => void;
  /** The agent run's own events. */
  watch: AgentRunWatch;
  board: RunProgressBoard;
  /** Stops the clock and "typing…"; resolves once the last edit has gone out. */
  close: () => Promise<void>;
}

export interface TelegramRunStatusOptions {
  /** When the request came in, for the clock; defaults to now. */
  startedAt?: number;
  now?: () => number;
}

export function createTelegramRunStatus(
  mctx: Pick<TelegramMessagingContext, 'getBot' | 'getStrings' | 'onLog'>,
  target: TelegramReplyTarget,
  options: TelegramRunStatusOptions = {},
): TelegramRunStatus {
  const now = options.now ?? Date.now;
  const startedAt = options.startedAt ?? now();
  // A private chat's id is the person's own; anything else (a group) is read by others.
  const kind: TelegramChatKind = target.chatId === target.userId ? 'private' : 'group';
  const board = createRunProgressBoard(now);
  let line: string | undefined;
  let closed = false;

  // Without an acknowledgement there is nothing to rewrite; "typing…" still goes on.
  const message = queuedMessageProgress(mctx, target, STATUS_EDIT_MS[kind], now);

  const render = (): void => {
    if (closed) return;
    const strings = mctx.getStrings();
    const activity = board.lastActivityAt();
    const timing = { elapsedMs: now() - startedAt, ...(activity !== undefined ? { idleMs: now() - activity } : {}) };
    // A run without steps (a search) shows its own line under the clock.
    if (activity === undefined && line !== undefined) {
      message.push(lineUnderClock(line, timing, strings));
      return;
    }
    message.push(kind === 'private' ? privateRunStatus(board, timing, strings) : sharedRunStatus(board, timing, strings));
  };

  const stopClock = startTelegramRunClock(() => mctx.getBot()?.api, target.chatId, kind, render);

  return {
    text(next) {
      line = next;
      render();
    },
    watch: {
      trace(event) {
        board.trace(event);
        render();
      },
      progress(progress, text) {
        board.progress(progress, text);
        render();
      },
    },
    board,
    async close() {
      closed = true;
      stopClock();
      await message.close();
    },
  };
}

/** The part of the Bot API the clock uses. */
interface ClockApi {
  sendChatAction: (chatId: number, action: 'typing') => Promise<unknown>;
}

/**
 * Keeps "typing…" on and calls `tick` every `STATUS_TICK_MS` until the returned function is called —
 * for every Telegram status that waits on a run: an agent run's, and a flow command's.
 */
export function startTelegramRunClock(
  getApi: () => ClockApi | undefined,
  chatId: number,
  kind: TelegramChatKind,
  tick: () => void,
): () => void {
  let stopped = false;
  let typingFailures = 0;
  const typing = (): void => {
    if (stopped || typingFailures >= TYPING_MAX_FAILURES) return;
    const api = getApi();
    if (!api) return;
    void api.sendChatAction(chatId, 'typing').then(
      () => { typingFailures = 0; },
      () => { typingFailures += 1; },
    );
  };
  typing();
  const typingTimer = setInterval(typing, TYPING_RENEW_MS[kind]);
  const tickTimer = setInterval(() => { if (!stopped) tick(); }, STATUS_TICK_MS[kind]);
  return () => {
    stopped = true;
    clearInterval(typingTimer);
    clearInterval(tickTimer);
  };
}
