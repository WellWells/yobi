import type { ChangeGate } from './approvedSend';
import { LineError } from './errors';
import { ONLINE_BUDGET_SECONDS } from './lineFreshness';
import { goQuote } from './lineGoText';
import type { TimelineCall, TimelineChat, TimelineReply } from './lineTimeline';
import type { NativeTimelineOp } from './nativeContract';

export const TIMELINE_PAUSE_MS = 1200;
export const TIMELINE_BUDGET_MS = ONLINE_BUDGET_SECONDS * 1000;

export interface TimelineHost {
  run(call: TimelineCall, mayGo?: ChangeGate): Promise<TimelineReply>;
  chat(arg: string, write: boolean, tool: string): Promise<TimelineChat>;
  storeDir(): Promise<string>;
  downloads(): Promise<{ dir: string; record: (files: string[]) => Promise<void> }>;
  exePath: string;
  now(): number;
  pause(ms: number): Promise<void>;
}

const LOCAL_DRY_RUNS: ReadonlySet<NativeTimelineOp> = new Set<NativeTimelineOp>(['note_add', 'note_comment', 'album_create', 'album_add', 'photo_delete']);

export class TimelineRun {
  private calls = 0;
  private last = 0;
  private readonly deadline: number;

  constructor(
    readonly host: TimelineHost,
    private readonly signal?: AbortSignal,
    private readonly mayGo?: ChangeGate,
  ) {
    this.deadline = host.now() + TIMELINE_BUDGET_MS;
  }

  stopped(): boolean {
    return this.signal?.aborted === true;
  }

  spent(): boolean {
    return this.stopped() || this.host.now() >= this.deadline;
  }

  async call(call: TimelineCall): Promise<TimelineReply> {
    const local = call.params?.dryRun === true && LOCAL_DRY_RUNS.has(call.op);
    if (!local) {
      if (this.calls > 0) {
        const wait = TIMELINE_PAUSE_MS - (this.host.now() - this.last);
        if (wait > 0) await this.host.pause(wait);
      }
      this.calls++;
    }
    try {
      return await this.host.run(call, this.mayGo);
    } finally {
      if (!local) this.last = this.host.now();
    }
  }
}

export function isTimelineId(id: string): boolean {
  return id !== '' && id.length <= 200 && !id.startsWith('.') && /^[0-9A-Za-z_.-]+$/.test(id) && /[0-9A-Za-z]/.test(id);
}

export function checkTimelineId(name: string, id: string): void {
  if (!isTimelineId(id)) throw new LineError('INVALID_ARGUMENT', `${name} needs an id as notes or albums print it; got ${goQuote(id)}`);
}

export function clampLimit(v: number, fallback: number, max: number): number {
  return v <= 0 ? fallback : Math.min(v, max);
}

export function rec(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function recs(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(rec) : [];
}

export function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function without(row: Record<string, unknown>, key: string): Record<string, unknown> {
  if (!(key in row)) return row;
  const copy = { ...row };
  delete copy[key];
  return copy;
}

function sharedNames(rows: readonly Record<string, unknown>[], nameKey: string, idKey: string): Set<string> {
  const ids = new Map<string, Set<string>>();
  for (const row of rows) {
    const name = text(row[nameKey]);
    const set = ids.get(name) ?? new Set<string>();
    set.add(text(row[idKey]));
    ids.set(name, set);
  }
  return new Set([...ids].filter(([, set]) => set.size > 1).map(([name]) => name));
}

export function trimAuthorIds(notes: readonly Record<string, unknown>[], ids: boolean): Record<string, unknown>[] {
  if (ids) return [...notes];
  const everyone = notes.flatMap((note) => [note, ...recs(note.comments)]);
  const shared = sharedNames(everyone, 'author', 'author_id');
  const trim = (row: Record<string, unknown>): Record<string, unknown> => (shared.has(text(row.author)) ? row : without(row, 'author_id'));
  return notes.map((note) => {
    const out = trim(note);
    return Array.isArray(note.comments) ? { ...out, comments: recs(note.comments).map(trim) } : out;
  });
}

export function trimUploaderIds(photos: readonly Record<string, unknown>[], ids: boolean): Record<string, unknown>[] {
  if (ids) return [...photos];
  const shared = sharedNames(photos, 'uploader', 'uploader_id');
  return photos.map((photo) => (shared.has(text(photo.uploader)) ? photo : without(photo, 'uploader_id')));
}
