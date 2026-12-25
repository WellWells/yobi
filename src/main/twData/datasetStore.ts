import { errorText } from '../../shared/errorText';
import { readCappedBody } from '../net/cappedBody';
import { RailCache, type Cached } from '../rail/railCache';
import { browserHeaders, type FetchFn } from '../rail/railHttp';

const MINUTE = 60_000;
const REQUEST_TIMEOUT_MS = 60_000;
export const RETRY_AFTER_FAILURE_MS = MINUTE;
export const RETRY_AFTER_SILENCE_MS = 5 * MINUTE;
const RETRY_AFTER_MAX_MS = 60 * MINUTE;
const HOST_GAP_MS = 400;
const BLOCKED_STATUSES: ReadonlySet<number> = new Set([307, 503]);
const BLOCKED_RETRIES_MS = [10_000, 20_000, 30_000] as const;

export interface Dataset<T> {
  id: string;
  name: string;
  url: string;
  page: string;
  freshMs: number;
  maxStaleMs: number;
  maxBytes: number;
  parse: (body: Buffer) => T | Promise<T>;
  dataDate(value: T): string | null;
  rosterSize?(value: T): number;
  onDisk?: boolean;
}

export interface Reading<T> {
  value: T;
  dataset: Dataset<T>;
  dataDate: string | null;
  checkedAt: number;
  stale?: { error: string; expired: boolean };
}

interface SourceMeta { etag?: string; lastModified?: string }

class SourceError extends Error {
  constructor(readonly status: number, readonly retryAfterMs?: number) {
    super(`HTTP ${status}`);
    this.name = 'SourceError';
  }
}

function readMeta(text: string | undefined): SourceMeta {
  try {
    return text ? JSON.parse(text) as SourceMeta : {};
  } catch {
    return {};
  }
}

function retryAfter(res: Response): number | undefined {
  const seconds = Number(res.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1_000, RETRY_AFTER_MAX_MS) : undefined;
}

export interface DatasetStoreDeps {
  dir: string | null;
  fetchFn?: FetchFn;
  now?: () => number;
  log?: (line: string) => void;
  wait?: (ms: number) => Promise<void>;
}

export class DatasetStore {
  private readonly disk: RailCache;
  private readonly memory: RailCache;
  private readonly fetchFn: FetchFn;
  readonly now: () => number;
  private readonly log: (line: string) => void;
  private readonly wait: (ms: number) => Promise<void>;
  private readonly hostQueue = new Map<string, Promise<void>>();
  private readonly failures = new Map<string, { until: number; error: string }>();

  constructor(deps: DatasetStoreDeps) {
    this.now = deps.now ?? Date.now;
    this.fetchFn = deps.fetchFn ?? ((url, init) => fetch(url, init));
    this.log = deps.log ?? (() => {});
    this.wait = deps.wait ?? ((ms) => new Promise((resolve) => { setTimeout(resolve, ms); }));
    this.disk = new RailCache(deps.dir, this.now);
    this.memory = new RailCache(null, this.now);
  }

  async read<T>(dataset: Dataset<T>): Promise<Reading<T>> {
    const cache = dataset.onDisk === false ? this.memory : this.disk;
    const failed = this.failures.get(dataset.id);
    if (failed && this.now() < failed.until) {
      const held = cache.peek<T>(dataset.id);
      if (!held) throw new Error(failed.error);
      return this.reading(dataset, { ...held, stale: { error: failed.error } });
    }
    return this.reading(dataset, await cache.stored<T>(dataset.id, dataset.freshMs, (previous) => this.load(dataset, previous)));
  }

  private reading<T>(dataset: Dataset<T>, held: Cached<T>): Reading<T> {
    return {
      value: held.value,
      dataset,
      dataDate: dataset.dataDate(held.value),
      checkedAt: held.at,
      ...(held.stale ? { stale: { error: held.stale.error, expired: this.now() - held.at > dataset.maxStaleMs } } : {}),
    };
  }

  private async load<T>(dataset: Dataset<T>, previous: Cached<T> | undefined): Promise<{ value: T; meta?: string } | 'unchanged'> {
    try {
      const result = await this.request(dataset, previous);
      this.failures.delete(dataset.id);
      return result;
    } catch (err) {
      const error = `${dataset.name}: ${errorText(err)}`;
      const silent = err instanceof Error && err.name === 'TimeoutError';
      const wait = err instanceof SourceError && err.retryAfterMs ? err.retryAfterMs : silent ? RETRY_AFTER_SILENCE_MS : RETRY_AFTER_FAILURE_MS;
      this.failures.set(dataset.id, { until: this.now() + wait, error });
      this.log(`[tw-data] ${dataset.id} not refreshed: ${error}`);
      throw new Error(error);
    }
  }

  private queued<T>(url: string, run: () => Promise<T>): Promise<T> {
    const { host } = new URL(url);
    const result = (this.hostQueue.get(host) ?? Promise.resolve()).then(run);
    this.hostQueue.set(host, result.then(() => undefined, () => undefined).then(() => this.wait(HOST_GAP_MS)));
    return result;
  }

  private async request<T>(dataset: Dataset<T>, previous: Cached<T> | undefined): Promise<{ value: T; meta?: string } | 'unchanged'> {
    const usable = previous !== undefined && this.now() - previous.at <= dataset.maxStaleMs;
    const retries = usable ? [] : BLOCKED_RETRIES_MS;
    for (let tries = 0; ; tries += 1) {
      try {
        return await this.queued(dataset.url, () => this.requestOnce(dataset, previous));
      } catch (err) {
        if (!(err instanceof SourceError) || !BLOCKED_STATUSES.has(err.status) || tries >= retries.length) throw err;
        await this.wait(retries[tries]);
      }
    }
  }

  private async requestOnce<T>(dataset: Dataset<T>, previous: Cached<T> | undefined): Promise<{ value: T; meta?: string } | 'unchanged'> {
    const meta = previous ? readMeta(previous.meta) : {};
    const res = await this.fetchFn(dataset.url, {
      headers: browserHeaders(dataset.url, {
        ...(meta.etag ? { 'If-None-Match': meta.etag } : {}),
        ...(meta.lastModified ? { 'If-Modified-Since': meta.lastModified } : {}),
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.status === 304 && previous) return 'unchanged';
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new SourceError(res.status, retryAfter(res));
    }
    const body = await readCappedBody(res, dataset.maxBytes);
    if (!body) throw new Error(`more than ${dataset.maxBytes} bytes`);
    const value = await dataset.parse(body);
    this.refuseWorse(dataset, value, previous);
    const etag = res.headers.get('etag') ?? undefined;
    const lastModified = res.headers.get('last-modified') ?? undefined;
    return { value, ...(etag || lastModified ? { meta: JSON.stringify({ etag, lastModified }) } : {}) };
  }

  private refuseWorse<T>(dataset: Dataset<T>, value: T, previous: Cached<T> | undefined): void {
    const size = dataset.rosterSize?.(value);
    if (size === 0) throw new Error('the official file is empty');
    if (!previous || this.now() - previous.at > dataset.maxStaleMs) return;
    const before = dataset.rosterSize?.(previous.value);
    if (size !== undefined && before !== undefined && size < before / 2) {
      throw new Error(`the official file shrank from ${before} rows to ${size}`);
    }
    const [date, heldDate] = [dataset.dataDate(value), dataset.dataDate(previous.value)];
    if (date && heldDate && date < heldDate) throw new Error(`the source sent an older file (${date}, held ${heldDate})`);
  }
}

export interface SourceNote {
  name: string;
  url: string;
  data_date: string | null;
  stale?: { reason: string; last_confirmed: string; expired: boolean };
}

export function taipeiMinute(ms: number): string {
  return new Date(ms + 8 * 60 * MINUTE).toISOString().slice(0, 16).replace('T', ' ');
}

export function sourceNote<T>(reading: Reading<T>): SourceNote {
  return {
    name: reading.dataset.name,
    url: reading.dataset.page,
    data_date: reading.dataDate,
    ...(reading.stale
      ? { stale: { reason: reading.stale.error, last_confirmed: taipeiMinute(reading.checkedAt), expired: reading.stale.expired } }
      : {}),
  };
}

export interface UnreadSource { name: string; url: string; error: string }

export async function readAll(
  store: DatasetStore,
  datasets: readonly Dataset<unknown>[],
): Promise<{ readings: Map<string, Reading<unknown>>; unread: UnreadSource[] }> {
  const readings = new Map<string, Reading<unknown>>();
  const unread: UnreadSource[] = [];
  const results = await Promise.allSettled(datasets.map((dataset) => store.read(dataset)));
  for (const [i, result] of results.entries()) {
    const { id, name, page } = datasets[i];
    if (result.status === 'fulfilled' && !result.value.stale?.expired) readings.set(id, result.value);
    else {
      const error = result.status === 'rejected' ? errorText(result.reason)
        : `${result.value.stale?.error} (last read ${taipeiMinute(result.value.checkedAt)}, too old to use)`;
      unread.push({ name, url: page, error });
    }
  }
  return { readings, unread };
}

export function failUnread(unread: readonly UnreadSource[]): never {
  throw new Error([...new Set(unread.map((source) => source.error))].join('; '));
}
