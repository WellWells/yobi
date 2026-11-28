/**
 * One tool call on a group's notes or albums: the core does one page, one item or one write per op,
 * so this keeps what line-cli keeps between them in one command: at least 1.2 s between calls that
 * reach LINE's server, and (Yobi's own limit, as for open chats) at most 75 s of reading per call,
 * so the MCP call never times out with the work half reported. Also the checks and the trimming of
 * ids that every notes and albums tool shares.
 */
import { LineError } from './errors';
import { ONLINE_BUDGET_SECONDS } from './lineFreshness';
import { goQuote } from './lineGoText';
import type { TimelineCall, TimelineChat, TimelineReply } from './lineTimeline';
import type { NativeTimelineOp } from './nativeContract';

/** The least time between two calls to LINE's server, as line-cli spaces them. */
export const TIMELINE_PAUSE_MS = 1200;
/** How long one tool call may spend reading from LINE's server. */
export const TIMELINE_BUDGET_MS = ONLINE_BUDGET_SECONDS * 1000;

/** What a notes or albums tool needs from the LINE service. */
export interface TimelineHost {
  /** One op of the native core. */
  run(call: TimelineCall): Promise<TimelineReply>;
  /** The group `arg` names, resolved as a call resolves it (exactly for a write); no call to LINE's server. */
  chat(arg: string, write: boolean, tool: string): Promise<TimelineChat>;
  /** The send log's folder. */
  storeDir(): Promise<string>;
  /** Downloads/Yobi, and the ledger its cleanup reads. */
  downloads(): Promise<{ dir: string; record: (files: string[]) => Promise<void> }>;
  /** The program the firewall has to allow: Yobi's own executable. */
  exePath: string;
  now(): number;
  pause(ms: number): Promise<void>;
}

// Writes whose dry run the core answers without any call to LINE's server.
const LOCAL_DRY_RUNS: ReadonlySet<NativeTimelineOp> = new Set<NativeTimelineOp>(['note_add', 'note_comment', 'album_create', 'album_add', 'photo_delete']);

/** The calls of one tool call: their pacing, the time budget and a cancel. */
export class TimelineRun {
  private calls = 0;
  private last = 0;
  private readonly deadline: number;

  constructor(
    readonly host: TimelineHost,
    private readonly signal?: AbortSignal,
  ) {
    this.deadline = host.now() + TIMELINE_BUDGET_MS;
  }

  /** Whether the run should start no further read: out of time, or cancelled. */
  spent(): boolean {
    return this.signal?.aborted === true || this.host.now() >= this.deadline;
  }

  /** One op, spaced from the call before it when it reaches LINE's server. */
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
      return await this.host.run(call);
    } finally {
      if (!local) this.last = this.host.now();
    }
  }
}

/**
 * line-cli's id check: notes, comments, albums and photos have ids of letters, digits, '_', '-' and
 * '.', with a letter or digit and no leading '.'. `name` is the parameter.
 */
export function isTimelineId(id: string): boolean {
  return id !== '' && id.length <= 200 && !id.startsWith('.') && /^[0-9A-Za-z_.-]+$/.test(id) && /[0-9A-Za-z]/.test(id);
}

/** isTimelineId, or INVALID_ARGUMENT naming the parameter. */
export function checkTimelineId(name: string, id: string): void {
  if (!isTimelineId(id)) throw new LineError('INVALID_ARGUMENT', `${name} needs an id as notes or albums print it; got ${goQuote(id)}`);
}

/** v as a command uses it: fallback when 0, at most max. */
export function clampLimit(v: number, fallback: number, max: number): number {
  return v <= 0 ? fallback : Math.min(v, max);
}

/** A record of the core's JSON (an empty one for anything else). */
export function rec(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** A list of the core's JSON (an empty one for anything else). */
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

// The names two people with different ids share among these rows.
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

/**
 * line-cli's trimAuthorIDs over notes read in several pages: author_id stays only with ids, or where
 * two people shown by the same name wrote in these notes or their comments.
 */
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

/** line-cli's trimUploaderIDs: uploader_id only with ids, or where two uploaders share a name. */
export function trimUploaderIds(photos: readonly Record<string, unknown>[], ids: boolean): Record<string, unknown>[] {
  if (ids) return [...photos];
  const shared = sharedNames(photos, 'uploader', 'uploader_id');
  return photos.map((photo) => (shared.has(text(photo.uploader)) ? photo : without(photo, 'uploader_id')));
}
