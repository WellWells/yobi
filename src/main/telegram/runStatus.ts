import type { TelegramReplyTarget } from '../../shared/types';
import type { AgentRunWatch } from '../chat/agentCommand';
import { createRunProgressBoard, lineUnderClock, privateRunStatus, sharedRunStatus, type RunProgressBoard } from '../botChat/runProgress';
import { queuedMessageProgress } from './progressMessage';
import type { TelegramMessagingContext } from './messaging';

export const STATUS_EDIT_MS = { private: 2_500, group: 6_000 } as const;
export const STATUS_TICK_MS = { private: 5_000, group: 10_000 } as const;
export const TYPING_RENEW_MS = { private: 4_500, group: 9_000 } as const;
const TYPING_MAX_FAILURES = 3;

export type TelegramChatKind = keyof typeof STATUS_TICK_MS;

export interface TelegramRunStatus {
  text: (line: string) => void;
  watch: AgentRunWatch;
  board: RunProgressBoard;
  close: () => Promise<void>;
}

export interface TelegramRunStatusOptions {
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
  const kind: TelegramChatKind = target.chatId === target.userId ? 'private' : 'group';
  const board = createRunProgressBoard(now);
  let line: string | undefined;
  let closed = false;

  const message = queuedMessageProgress(mctx, target, STATUS_EDIT_MS[kind], now);

  const render = (): void => {
    if (closed) return;
    const strings = mctx.getStrings();
    const activity = board.lastActivityAt();
    const timing = { elapsedMs: now() - startedAt, ...(activity !== undefined ? { idleMs: now() - activity } : {}) };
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

interface ClockApi {
  sendChatAction: (chatId: number, action: 'typing') => Promise<unknown>;
}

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
