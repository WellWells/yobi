import type { TelegramReplyTarget } from '../../shared/types';
import type { TelegramMessagingContext } from './messaging';

/**
 * One status message rewritten as a run moves along. Telegram rate-limits edits (and rejects an
 * edit that changes nothing), so lines arriving faster than `intervalMs` collapse into the latest
 * one, and edits go out one at a time in order.
 */
export interface ProgressMessage {
  push: (text: string) => void;
  /** Stops further edits; resolves once the last one has gone out, so a final edit lands after it. */
  close: () => Promise<void>;
}

/** Telegram's own words when an edit would leave the message as it is: the text is already shown. */
const NOT_MODIFIED = /message is not modified/i;
/** The longest wait a 429's `retry_after` is honoured for; past it the next line simply waits its turn. */
const MAX_RETRY_AFTER_MS = 60_000;

interface TelegramApiFailure {
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number };
}

function failureOf(err: unknown): TelegramApiFailure {
  return err && typeof err === 'object' ? err as TelegramApiFailure : {};
}

export interface ProgressMessageOptions {
  /** Told once per kind of failure (an edit refused, rate-limited…), never with the text. */
  onLog?: (message: string) => void;
}

export function createProgressMessage(
  edit: (text: string) => Promise<unknown>,
  intervalMs = 3_000,
  now: () => number = Date.now,
  options: ProgressMessageOptions = {},
): ProgressMessage {
  /** What the message is known to say: set only once an edit went through (or changed nothing). */
  let shown = '';
  /** The edit on its way. */
  let sending: string | null = null;
  let pending: string | null = null;
  let lastAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();
  let closed = false;
  const logged = new Set<string>();

  const logOnce = (kind: string, message: string): void => {
    if (logged.has(kind)) return;
    logged.add(kind);
    options.onLog?.(message);
  };

  const schedule = (): void => {
    if (timer || closed || pending === null) return;
    const wait = Math.max(0, lastAt + intervalMs - now());
    if (wait === 0) flush();
    else timer = setTimeout(flush, wait);
  };

  const failed = (text: string, err: unknown): void => {
    const failure = failureOf(err);
    if (NOT_MODIFIED.test(failure.description ?? (err instanceof Error ? err.message : ''))) {
      shown = text;
      return;
    }
    if (failure.error_code === 429) {
      const retryMs = Math.min(MAX_RETRY_AFTER_MS, Math.max(0, (failure.parameters?.retry_after ?? 0) * 1000));
      logOnce('429', `[telegram] status edit rate-limited — waiting ${Math.round(retryMs / 1000)} s`);
      // The next edit waits out Telegram's own pause; this line goes again unless a newer one came.
      lastAt = Math.max(lastAt, now() + retryMs - intervalMs);
      pending ??= text;
      return;
    }
    const reason = failure.description ?? (err instanceof Error ? err.message : String(err));
    logOnce(`e${failure.error_code ?? ''}`, `[telegram] status edit failed: ${reason}`);
  };

  const flush = (): void => {
    timer = null;
    if (closed || pending === null) return;
    const text = pending;
    pending = null;
    lastAt = now();
    sending = text;
    chain = chain
      .then(() => edit(text))
      .then(() => { shown = text; }, (err: unknown) => failed(text, err))
      .finally(() => {
        if (sending === text) sending = null;
        schedule();
      });
  };

  return {
    push(text) {
      if (closed || !text || text === (pending ?? sending ?? shown)) return;
      pending = text;
      schedule();
    },
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      pending = null;
      return chain;
    },
  };
}

const QUEUED_PROGRESS_INTERVAL_MS = 4_000;

/**
 * Rewrites the "queued" acknowledgement in place while a builtin or /agent run moves along.
 * Without an acknowledgement there is nothing to rewrite, so every line is dropped.
 */
export function queuedMessageProgress(
  mctx: Pick<TelegramMessagingContext, 'getBot'> & Partial<Pick<TelegramMessagingContext, 'onLog'>>,
  target: TelegramReplyTarget,
  intervalMs: number = QUEUED_PROGRESS_INTERVAL_MS,
  now: () => number = Date.now,
): ProgressMessage {
  const messageId = target.queuedMessageId;
  if (messageId === undefined) return { push: () => {}, close: async () => {} };
  return createProgressMessage(async (text) => {
    await mctx.getBot()?.api.editMessageText(target.chatId, messageId, text);
  }, intervalMs, now, mctx.onLog ? { onLog: mctx.onLog } : {});
}
