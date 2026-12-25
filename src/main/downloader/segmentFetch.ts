import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { streamRequest } from './streamFetch';
import type { StreamRequestOptions } from './streamFetch';
import { StreamHttpError, StreamRefusedError, StreamTooLargeError, streamAbortError } from './streamTypes';
import type { FetchLimit, SegmentPlan, SegmentRef } from './streamTypes';

export interface ByteBudget {
  take: (n: number) => void;
  signal: AbortSignal;
  overrun: () => StreamTooLargeError | null;
}

export function byteBudget(limit: FetchLimit): ByteBudget {
  const controller = new AbortController();
  let received = 0;
  let over: StreamTooLargeError | null = null;
  return {
    take: (n) => {
      received += n;
      if (received <= limit.bytes) return;
      over ??= new StreamTooLargeError(limit, received);
      controller.abort(over);
      throw over;
    },
    signal: controller.signal,
    overrun: () => over,
  };
}

export interface SegmentFetchOptions extends StreamRequestOptions {
  label: string;
  concurrency?: number;
  retries?: number;
  retryDelayMs?: number;
  onBytes?: (added: number) => void;
  budget?: ByteBudget;
}

export const STALL_TIMEOUT_MS = 30_000;
export const MAX_SEGMENT_BYTES = 64_000_000;

export function isRetryable(err: unknown): boolean {
  if (err instanceof StreamRefusedError || err instanceof StreamTooLargeError) return false;
  if (err instanceof StreamHttpError) return err.status === 0 || err.status === 408 || err.status === 429 || err.status >= 500;
  return true;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function counter(onBytes: ((added: number) => void) | undefined): { reset: () => void; add: (n: number) => void } {
  let reached = 0;
  let current = 0;
  return {
    reset: () => {
      current = 0;
    },
    add: (n) => {
      current += n;
      if (current > reached) {
        onBytes?.(current - reached);
        reached = current;
      }
    },
  };
}

async function* chunksOf(response: Response, stall: { arm: () => void }): AsyncGenerator<Uint8Array> {
  if (!response.body) throw new StreamHttpError('The answer has no body', response.status);
  stall.arm();
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    stall.arm();
    yield chunk;
  }
}

function stallTimer(): { signal: AbortSignal; arm: () => void; stop: () => void } {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = (): void => clearTimeout(timer);
  return {
    signal: controller.signal,
    arm: () => {
      stop();
      timer = setTimeout(() => controller.abort(new StreamHttpError(`No data for ${STALL_TIMEOUT_MS / 1_000} s`, 0)), STALL_TIMEOUT_MS);
    },
    stop,
  };
}

function answersRange(response: Response, ref: SegmentRef): boolean {
  if (!ref.range) return response.ok;
  if (response.status === 206) return true;
  const length = Number(response.headers.get('content-length') ?? '');
  return response.status === 200 && ref.range.offset === 0 && length === ref.range.length;
}

async function fetchSegmentOnce(ref: SegmentRef, options: SegmentFetchOptions, count: ReturnType<typeof counter>): Promise<Uint8Array> {
  const stall = stallTimer();
  try {
    const { response } = await streamRequest(ref.url, options, { ...(ref.range ? { range: ref.range } : {}), signal: stall.signal });
    if (!answersRange(response, ref)) {
      await response.body?.cancel().catch(() => {});
      throw new StreamHttpError(`HTTP ${response.status} for a segment`, response.status === 200 ? 416 : response.status);
    }
    const parts: Uint8Array[] = [];
    let size = 0;
    const most = Math.min(ref.range?.length ?? MAX_SEGMENT_BYTES, MAX_SEGMENT_BYTES);
    count.reset();
    for await (const chunk of chunksOf(response, stall)) {
      options.budget?.take(chunk.length);
      size += chunk.length;
      if (size > most) throw new StreamHttpError('A segment is larger than announced', 0);
      parts.push(chunk);
      count.add(chunk.length);
    }
    if (ref.range && size !== ref.range.length) throw new StreamHttpError(`A segment ended at ${size} of ${ref.range.length} bytes`, 0);
    return Buffer.concat(parts);
  } finally {
    stall.stop();
  }
}

async function withRetries<T>(options: SegmentFetchOptions, attempt: () => Promise<T>): Promise<T> {
  const retries = options.retries ?? 3;
  for (let n = 0; ; n++) {
    try {
      return await attempt();
    } catch (err) {
      options.signal?.throwIfAborted();
      if (n >= retries || !isRetryable(err)) throw err;
      await wait((options.retryDelayMs ?? 1_000) * (n + 1), options.signal);
    }
  }
}

async function fetchOrdered(plan: SegmentPlan, handle: fs.FileHandle, options: SegmentFetchOptions): Promise<number> {
  const concurrency = Math.max(1, options.concurrency ?? 4);
  const failed = new AbortController();
  const signals = [failed.signal, ...(options.signal ? [options.signal] : []), ...(options.budget ? [options.budget.signal] : [])];
  const inner: SegmentFetchOptions = { ...options, signal: AbortSignal.any(signals) };
  const inflight: Array<Promise<Uint8Array>> = [];
  let started = 0;
  const start = (): void => {
    const ref = plan.segments[started++];
    const count = counter(options.onBytes);
    const pending = withRetries(inner, () => fetchSegmentOnce(ref, inner, count));
    pending.catch(() => {});
    inflight.push(pending);
  };
  let written = 0;
  try {
    while (started < plan.segments.length && inflight.length < concurrency) start();
    while (inflight.length > 0) {
      const data = await (inflight.shift() as Promise<Uint8Array>);
      await handle.write(data);
      written += data.length;
      if (started < plan.segments.length) start();
    }
    return written;
  } finally {
    failed.abort();
  }
}

function pieceOf(response: Response, offset: number, pieceBytes: number): { end: number; total: number } | null {
  const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') ?? '');
  if (!range) return null;
  const [start, last, total] = range.slice(1).map(Number);
  return start === offset && last >= start && last < offset + pieceBytes && last < total ? { end: last + 1, total } : null;
}

async function fetchWhole(ref: SegmentRef, handle: fs.FileHandle, options: SegmentFetchOptions): Promise<number> {
  const { pieceBytes } = ref;
  const count = counter(options.onBytes);
  let written = 0;
  let total: number | null = null;
  let complete = false;
  const request = async (): Promise<void> => {
    const stall = stallTimer();
    try {
      const range = pieceBytes ? { offset: written, length: pieceBytes } : written > 0 ? { offset: written } : undefined;
      const { response } = await streamRequest(ref.url, options, { ...(range ? { range } : {}), signal: stall.signal });
      const piece = pieceBytes && response.status === 206 ? pieceOf(response, written, pieceBytes) : null;
      const mismatched = response.status === 206 ? !piece || (total !== null && piece.total !== total) : response.ok && total !== null;
      if (pieceBytes && mismatched) {
        await response.body?.cancel().catch(() => {});
        throw new StreamHttpError('The answer is not the piece asked for', 416);
      }
      const resumed = written > 0 && response.status === 206 && (response.headers.get('content-range') ?? '').startsWith(`bytes ${written}-`);
      if (piece) {
        total = piece.total;
      } else if (!resumed) {
        if (!response.ok || response.status === 206) {
          await response.body?.cancel().catch(() => {});
          throw new StreamHttpError(`HTTP ${response.status} for the file`, response.status);
        }
        await handle.truncate(0);
        written = 0;
        count.reset();
      }
      for await (const chunk of chunksOf(response, stall)) {
        options.budget?.take(chunk.length);
        if (piece && written + chunk.length > piece.end) throw new StreamHttpError('A piece is larger than announced', 0);
        await handle.write(chunk, 0, chunk.length, written);
        written += chunk.length;
        count.add(chunk.length);
      }
      if (piece && written < piece.end) throw new StreamHttpError(`A piece ended at ${written} of ${piece.end} bytes`, 0);
      complete = !piece || written === piece.total;
    } finally {
      stall.stop();
    }
  };
  while (!complete) await withRetries(options, request);
  return written;
}

export async function fetchPlanToFile(plan: SegmentPlan, file: string, options: SegmentFetchOptions): Promise<number> {
  if (plan.segments.length === 0) throw new StreamHttpError('Nothing to download', 0);
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.part`);
  const handle = await fs.open(temp, 'w');
  let closed = false;
  try {
    const whole = plan.segments.length === 1 && !plan.segments[0].range;
    const size = whole ? await fetchWhole(plan.segments[0], handle, options) : await fetchOrdered(plan, handle, options);
    await handle.close();
    closed = true;
    await fs.rename(temp, file);
    return size;
  } catch (err) {
    if (!closed) await handle.close().catch(() => {});
    await fs.rm(temp, { force: true }).catch(() => {});
    if (options.signal?.aborted) throw streamAbortError(options.label);
    throw options.budget?.overrun() ?? err;
  }
}
