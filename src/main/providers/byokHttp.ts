import { BYOK_REQUEST_FAILED_PREFIX, ByokFailure, extractApiErrorDetail } from './byokCore';
import type { ByokChatStream, ByokStreamResult } from './byokCore';

const MIN_COOLDOWN_MS = 1_000;
const MAX_COOLDOWN_MS = 5 * 60_000;

export function parseRetryAfter(header: string | null | undefined): number | undefined {
  if (!header?.trim()) return undefined;
  const clamp = (ms: number): number => Math.min(MAX_COOLDOWN_MS, Math.max(MIN_COOLDOWN_MS, ms));
  const seconds = Number(header.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return clamp(seconds * 1_000);
  const when = Date.parse(header);
  return Number.isFinite(when) ? clamp(when - Date.now()) : undefined;
}

export async function fetchWithByokTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  signal?: AbortSignal,
  onHeaders?: (headers: Headers) => void,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = (): void => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}aborted`);
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const mapTransportError = (err: unknown): Error => {
    if (signal?.aborted) return new Error(`${BYOK_REQUEST_FAILED_PREFIX}aborted`);
    if (controller.signal.aborted) {
      return new Error(`${BYOK_REQUEST_FAILED_PREFIX}timed out after ${Math.ceil(timeoutMs / 1_000)} seconds`);
    }
    const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
    const detail = cause?.code ?? cause?.message ?? (err instanceof Error ? err.message : String(err));
    return new Error(`${BYOK_REQUEST_FAILED_PREFIX}${detail}`);
  };

  try {
    let httpResponse: Response;
    let bodyText: string;
    try {
      httpResponse = await fetch(url, { ...init, signal: controller.signal });
      bodyText = await httpResponse.text();
    } catch (err: unknown) {
      throw mapTransportError(err);
    }
    if (!httpResponse.ok) {
      throw new ByokFailure(
        `${BYOK_REQUEST_FAILED_PREFIX}HTTP ${httpResponse.status} — ${extractApiErrorDetail(bodyText)}`,
        {
          status: httpResponse.status,
          retryAfterMs: parseRetryAfter(httpResponse.headers.get('retry-after')),
        },
      );
    }
    onHeaders?.(httpResponse.headers);
    return bodyText;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

export const STREAM_TOTAL_TIMEOUT_FACTOR = 3;

export async function streamByokChat(
  url: string,
  init: RequestInit,
  idleTimeoutMs: number,
  stream: ByokChatStream,
  signal?: AbortSignal,
): Promise<ByokStreamResult> {
  const controller = new AbortController();
  let abortedByIdle = false;
  let abortedByDeadline = false;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const totalTimeoutMs = idleTimeoutMs * STREAM_TOTAL_TIMEOUT_FACTOR;
  const deadlineTimer = setTimeout(() => { abortedByDeadline = true; controller.abort(); }, totalTimeoutMs);
  const resetIdle = (): void => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { abortedByIdle = true; controller.abort(); }, idleTimeoutMs);
  };
  const onExternalAbort = (): void => controller.abort();
  if (signal) {
    if (signal.aborted) throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}aborted`);
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const mapTransportError = (err: unknown): Error => {
    if (signal?.aborted) return new Error(`${BYOK_REQUEST_FAILED_PREFIX}aborted`);
    if (abortedByDeadline) {
      return new Error(`${BYOK_REQUEST_FAILED_PREFIX}still streaming after ${Math.ceil(totalTimeoutMs / 1_000)} seconds — gave up`);
    }
    if (abortedByIdle) {
      return new Error(`${BYOK_REQUEST_FAILED_PREFIX}timed out after ${Math.ceil(idleTimeoutMs / 1_000)} seconds with no output`);
    }
    const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
    const detail = cause?.code ?? cause?.message ?? (err instanceof Error ? err.message : String(err));
    return new Error(`${BYOK_REQUEST_FAILED_PREFIX}${detail}`);
  };

  try {
    resetIdle();
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: controller.signal });
    } catch (err: unknown) {
      throw mapTransportError(err);
    }
    resetIdle();

    if (!response.ok) {
      const bodyText = await response.text().catch(() => '');
      throw new ByokFailure(
        `${BYOK_REQUEST_FAILED_PREFIX}HTTP ${response.status} — ${extractApiErrorDetail(bodyText)}`,
        {
          status: response.status,
          retryAfterMs: parseRetryAfter(response.headers.get('retry-after')),
        },
      );
    }

    if (!response.body) {
      let bodyText: string;
      try {
        bodyText = await response.text();
      } catch (err: unknown) {
        throw mapTransportError(err);
      }
      const whole = stream.whole(bodyText);
      if (!whole.content && !whole.toolCalls?.length && !whole.cutToolCall) throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}empty or malformed completion response`);
      return whole;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let rawBody = '';

    for (;;) {
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await reader.read();
      } catch (err: unknown) {
        const sofar = stream.partial();
        if ((abortedByIdle || abortedByDeadline) && sofar.content) return { ...sofar, truncated: true };
        throw mapTransportError(err);
      }
      if (result.done) break;
      resetIdle();
      const decoded = decoder.decode(result.value, { stream: true });
      rawBody += decoded;
      buffer += decoded;

      let nlIndex: number;
      while ((nlIndex = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nlIndex);
        buffer = buffer.slice(nlIndex + 1);
        if (stream.consumeLine(line) === 'done') return stream.finish(rawBody);
      }
    }
    if (buffer.trim()) stream.consumeLine(buffer);
    return stream.finish(rawBody);
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    clearTimeout(deadlineTimer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
