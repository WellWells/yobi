import type { TelegramReplyTarget } from '../../shared/types';
import type { TelegramMessagingContext } from './messaging';

export interface ProgressMessage {
  push: (text: string) => void;
  close: () => Promise<void>;
}

const NOT_MODIFIED = /message is not modified/i;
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
  onLog?: (message: string) => void;
}

export function createProgressMessage(
  edit: (text: string) => Promise<unknown>,
  intervalMs = 3_000,
  now: () => number = Date.now,
  options: ProgressMessageOptions = {},
): ProgressMessage {
  let shown = '';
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
