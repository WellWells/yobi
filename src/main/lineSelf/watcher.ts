import { statSync } from 'node:fs';
import { latestMessageMark, watchedMessagesAfter, type MessageMark, type WatchedMessage } from '../line/ownMessages';
import type { LineReader } from '../line/reader';

export const LINE_SELF_POLL_MS = 1_500;
const MAX_FAILED_WAIT_MS = 300_000;
const READ_LIMIT = 200;
const PENDING_HOLD_MS = 120_000;
export const START_GRACE_MS = 120_000;
const HANDLED_IDS_KEPT = 2_000;
const SERVER_ID_RE = /^\d+$/u;

export interface LineSelfStore {
  openFresh: () => Promise<{ reader: LineReader; close: () => void }>;
  databasePath: () => Promise<string | null>;
}

export interface LineSelfWatcherDeps {
  store: LineSelfStore;
  ownMid: string;
  query?: (reader: LineReader, mark: MessageMark, limit: number) => WatchedMessage[];
  onMessages: (messages: WatchedMessage[]) => Promise<void>;
  onLog: (message: string) => void;
  logTag?: string;
  statMs?: (path: string) => number;
  now?: () => number;
  intervalMs?: number;
}

function fileWriteMs(path: string): number {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
}

export class LineSelfWatcher {
  private mark: MessageMark = { byRow: false, rowId: 0, createdMs: 0 };
  private handling: MessageMark | null = null;
  private cutoffMs = 0;
  private readonly handled = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastWrite = '';
  private running = false;
  private stopped = false;
  private readFailures = 0;
  private nextLookAt = 0;
  private loggedFailure = '';
  private readonly statMs: (path: string) => number;
  private readonly now: () => number;

  constructor(private readonly deps: LineSelfWatcherDeps) {
    this.statMs = deps.statMs ?? fileWriteMs;
    this.now = deps.now ?? Date.now;
  }

  async start(from?: MessageMark): Promise<void> {
    this.cutoffMs = this.now() - START_GRACE_MS;
    const latest = await this.read((reader) => latestMessageMark(reader.access()));
    const goesOn = from !== undefined && from.byRow === latest.byRow && from.rowId <= latest.rowId;
    this.mark = goesOn ? from : latest;
    this.lastWrite = goesOn ? '' : await this.writeStamp();
    if (this.stopped) return;
    this.timer = setInterval(() => { void this.tick(); }, this.deps.intervalMs ?? LINE_SELF_POLL_MS);
  }

  position(): MessageMark {
    return this.handling ?? this.mark;
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.handled.clear();
  }

  async tick(force = false): Promise<void> {
    if (this.running) return;
    if (!force && this.now() < this.nextLookAt) return;
    this.running = true;
    let reading = true;
    try {
      const stamp = await this.writeStamp();
      if (!force && stamp === this.lastWrite) return;
      const rows = await this.read((reader) => this.deps.query
        ? this.deps.query(reader, this.mark, READ_LIMIT)
        : watchedMessagesAfter(reader.access(), this.mark, { ownIds: new Set([this.deps.ownMid]), limit: READ_LIMIT }));
      if (this.stopped) return;
      reading = false;
      this.readFailures = 0;
      this.nextLookAt = 0;
      this.loggedFailure = '';
      if (rows.length < READ_LIMIT) this.lastWrite = stamp;
      const before = this.mark;
      const fresh = this.advance(rows);
      if (fresh.length === 0) return;
      this.handling = before;
      await this.deps.onMessages(fresh);
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      if (reading) {
        this.readFailures += 1;
        this.nextLookAt = this.now() + Math.min(LINE_SELF_POLL_MS * 2 ** this.readFailures, MAX_FAILED_WAIT_MS);
        if (this.loggedFailure === detail) return;
        this.loggedFailure = detail;
      }
      this.deps.onLog(`${this.deps.logTag ?? '[lineSelf]'} reading LINE's database failed: ${detail}`);
    } finally {
      this.handling = null;
      this.running = false;
    }
  }

  private advance(rows: WatchedMessage[]): WatchedMessage[] {
    const out: WatchedMessage[] = [];
    let hold: WatchedMessage | null = null;
    for (const row of rows) {
      const id = row.message.id ?? '';
      if (!SERVER_ID_RE.test(id)) {
        if (!hold && this.now() - row.createdMs < PENDING_HOLD_MS) hold = row;
        continue;
      }
      if (this.handled.has(id) || row.createdMs < this.cutoffMs) continue;
      this.handled.add(id);
      if (this.handled.size > HANDLED_IDS_KEPT) this.handled.delete(this.handled.values().next().value as string);
      out.push(row);
    }
    const last = rows[rows.length - 1];
    if (hold) {
      this.mark = { ...this.mark, rowId: Math.max(hold.rowId - 1, 0), createdMs: hold.createdMs - 1 };
    } else if (last) {
      this.mark = { ...this.mark, rowId: last.rowId, createdMs: Math.max(this.mark.createdMs, last.createdMs) };
    }
    return out;
  }

  private async writeStamp(): Promise<string> {
    const path = await this.deps.store.databasePath();
    return path ? `${this.statMs(path)}|${this.statMs(`${path}-wal`)}` : '';
  }

  private async read<T>(fn: (reader: LineReader) => T): Promise<T> {
    const { reader, close } = await this.deps.store.openFresh();
    try {
      return fn(reader);
    } finally {
      close();
    }
  }
}
