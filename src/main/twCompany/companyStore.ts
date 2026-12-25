import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { setTimeout as delay } from 'node:timers/promises';
import { errorText } from '../../shared/errorText';
import { renameWhenUnlocked } from '../managedTools/rename';
import type { FetchFn } from '../rail/railHttp';
import { DatasetStore, sourceNote, type SourceNote, type UnreadSource } from '../twData/datasetStore';
import { CompanyApi, within } from './companyApi';
import { buildIndex } from './companyBuild';
import { FILES, SCHEMA, SOURCES, type Metadata, type Source } from './companySources';

const HOUR = 3_600_000;
interface Options {
  dir: string;
  fetchFn?: FetchFn;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  timeoutMs?: number;
}

export interface IndexRead {
  file?: string;
  note?: SourceNote;
  unread?: UnreadSource;
  preparing?: boolean;
}

async function download(response: Response, file: string, max: number, signal: AbortSignal): Promise<string> {
  const length = Number(response.headers.get('content-length'));
  if (response.status !== 200 || !response.body || length > max) {
    await response.body?.cancel();
    throw new Error(`Invalid download (HTTP ${response.status})`);
  }
  const hash = createHash('sha256');
  let total = 0;
  const input = Readable.fromWeb(response.body as ReadableStream<Uint8Array>, { signal });
  await pipeline(input, async function* (chunks) {
    for await (const chunk of chunks) {
      total += chunk.byteLength;
      if (total > max) throw new Error('Registry exceeds size limit');
      hash.update(chunk);
      yield chunk;
    }
  }, fs.createWriteStream(file, { flags: 'wx' }), { signal });
  if (length > 0 && !response.headers.has('content-encoding') && length !== total) throw new Error('Incomplete download');
  return hash.digest('hex');
}

export class CompanyStore {
  private readonly now: () => number;
  private readonly fetchFn: FetchFn;
  private readonly datasets: DatasetStore;
  private readonly held = new Map<Source, Metadata>();
  private readonly failures = new Map<Source, { until: number; error: string }>();
  private readonly jobs = new Map<Source, Promise<void>>();
  private readonly abort = new AbortController();
  private readonly opening: Promise<void>;
  readonly api: CompanyApi;

  constructor(private readonly options: Options) {
    this.now = options.now ?? Date.now;
    this.fetchFn = options.fetchFn ?? fetch;
    this.api = new CompanyApi(options, this.abort.signal);
    this.opening = this.openAll();
    this.datasets = new DatasetStore({
      dir: null, now: this.now, log: options.log,
      fetchFn: (url, init) => {
        const source = SOURCES.find((s) => FILES[s].url === url);
        if (!source) throw new Error('Unknown company source');
        return this.stream(source, init?.headers);
      },
      wait: options.wait ?? ((ms) => delay(Math.max(ms, 1_000), undefined, { signal: this.abort.signal }).catch(() => {})),
    });
  }

  private file(source: Source): string {
    return path.join(this.options.dir, `${source}.db`);
  }

  private async openAll() {
    const entries = await fs.promises.readdir(this.options.dir).catch(() => []);
    for (const entry of entries) {
      if (/^\..+\.(?:download|tmp)$/u.test(entry)) {
        await fs.promises.rm(path.join(this.options.dir, entry), { force: true }).catch(() => {});
      }
    }
    await Promise.all(SOURCES.map((s) => this.open(s)));
  }

  deadline(): AbortSignal {
    return AbortSignal.any([this.abort.signal, AbortSignal.timeout(this.options.timeoutMs ?? 5 * 60_000)]);
  }

  async close() {
    this.abort.abort();
    await Promise.allSettled([this.opening, ...this.jobs.values()]);
  }

  private async open(source: Source): Promise<void> {
    const file = this.file(source);
    if (!fs.existsSync(file)) return;
    try {
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        db.prepare(source === 'pcc' ? 'SELECT id FROM banned' : 'SELECT id,key FROM firms');
        const json = db.prepare('SELECT json FROM manifest').get()?.json;
        this.held.set(source, await FILES[source].parse(Buffer.from(String(json))));
      } finally { db.close(); }
    } catch {
      this.held.delete(source);
    }
  }

  private async stream(source: Source, headers?: HeadersInit): Promise<Response> {
    const signal = this.abort.signal;
    signal.throwIfAborted();
    const previous = this.held.get(source);
    const dataset = FILES[source];
    const checked = this.now();
    const temp = path.join(this.options.dir, `.${source}-${randomUUID()}`);
    const input = `${temp}.download`;
    const out = `${temp}.tmp`;
    try {
      await fs.promises.mkdir(this.options.dir, { recursive: true });
      const conditional = new Headers(headers);
      if (previous?.etag) conditional.set('If-None-Match', previous.etag);
      if (previous?.modified) conditional.set('If-Modified-Since', previous.modified);
      const response = await this.fetchFn(dataset.url, {
        headers: conditional,
        signal: AbortSignal.any([signal, AbortSignal.timeout(6 * 60_000)]),
      });
      const unchanged = response.status === 304 && previous;
      if (!unchanged && !response.ok) return response;
      const sha256 = unchanged ? previous.sha256 : await download(response, input, dataset.maxBytes, signal);
      signal.throwIfAborted();
      const validators = unchanged ? previous : {
        etag: response.headers.get('etag') ?? undefined,
        modified: response.headers.get('last-modified') ?? undefined,
      };
      if (previous && sha256 === previous.sha256) {
        const meta = { ...previous, ...validators, checked };
        const db = new DatabaseSync(this.file(source));
        try { db.prepare('UPDATE manifest SET json=?').run(JSON.stringify(meta)); }
        finally { db.close(); }
        return Response.json(meta);
      }
      const meta = await buildIndex(input, out, {
        ...validators, schema: SCHEMA, source, checked, sha256, date: '', count: 0,
      }, signal);
      signal.throwIfAborted();
      if (previous && checked - previous.checked <= dataset.maxStaleMs &&
          (meta.date < previous.date || (source !== 'pcc' && meta.count < previous.count / 2))) {
        throw new Error('Older or incomplete registry');
      }
      await renameWhenUnlocked(out, this.file(source), this.options.wait ?? ((ms) => delay(ms, undefined, { signal })),
        [50, 100, 250, 500, 1_000, 2_000]);
      return Response.json(meta);
    } finally {
      for (const file of [input, out]) await fs.promises.rm(file, { force: true }).catch(() => undefined);
    }
  }

  private async refresh(source: Source): Promise<void> {
    if (this.now() < (this.failures.get(source)?.until ?? 0)) return;
    try {
      const result = await this.datasets.read(FILES[source]);
      if (result.stale) throw new Error(result.stale.error);
      this.held.set(source, result.value);
      this.failures.delete(source);
    } catch (error) {
      this.failures.set(source, { error: errorText(error), until: this.now() + HOUR });
    }
  }

  async index(source: Source, signal: AbortSignal, localOnly = false): Promise<IndexRead> {
    await this.opening;
    const dataset = FILES[source];
    const { name, url } = dataset;
    const cached = this.held.get(source);
    if (localOnly && !cached) return {};
    signal.throwIfAborted();
    const age = cached ? this.now() - cached.checked : Infinity;
    const background = source !== 'pcc' && age <= dataset.maxStaleMs;
    if (age >= dataset.freshMs) {
      const job = this.jobs.get(source) ?? this.refresh(source).finally(() => this.jobs.delete(source));
      this.jobs.set(source, job);
      if (!background) {
        try { await within(job, signal); }
        catch { return { preparing: true, unread: { name, url, error: 'Index still preparing' } }; }
      }
    }
    const value = this.held.get(source);
    const error = this.failures.get(source)?.error;
    if (!value) return { unread: { name, url, error: error ?? 'Index unavailable' } };
    const stale = !background && error ? { error, expired: this.now() - value.checked > dataset.maxStaleMs } : undefined;
    const note = sourceNote({ value, dataset, dataDate: value.date, checkedAt: value.checked, stale });
    return { note, file: stale?.expired ? undefined : this.file(source) };
  }
}
