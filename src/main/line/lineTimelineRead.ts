/**
 * Reading a group's notes and albums the way line-cli's notes and albums commands do, one page per
 * op of the core: the pages are merged, ordered and cut here, with line-cli's stop rules, caps and
 * notes. The core is always asked for every id (ids: true), so the author and uploader ids can be
 * trimmed over everything read rather than page by page.
 */
import { limitNote, TOOL_WORDS } from './lineNotes';
import { clampLimit, rec, recs, text, TIMELINE_BUDGET_MS, trimAuthorIds, trimUploaderIds, type TimelineRun } from './lineTimelineRun';
import type { TimelineChat } from './lineTimeline';
import type { NativeNoteCursor, NativeTimelineObject } from './nativeContract';

export const DEFAULT_NOTES_LIMIT = 20;
export const MAX_NOTES_LIMIT = 500;
export const MAX_NOTE_INLINE_COMMENTS = 50;
export const DEFAULT_NOTE_COMMENTS = 50;
export const MAX_NOTE_COMMENTS = 500;
export const DEFAULT_ALBUM_PHOTOS_LIMIT = 100;
export const MAX_ALBUM_PHOTOS_LIMIT = 1000;
const MAX_NOTE_PAGES = 25;
const MAX_COMMENT_PAGES = 25;
const MAX_PHOTO_PAGES = 20;
const ALBUM_PHOTO_PAGE = 100;
const BUDGET_SECONDS = TIMELINE_BUDGET_MS / 1000;

export interface TimelineAnswer {
  value: unknown;
  notes: string[];
}

export interface NotesQuery {
  chat: string;
  limit: number;
  comments: number;
  /** Unix ms; 0 = open. */
  sinceMs: number;
  untilMs: number;
  cursor?: NativeNoteCursor;
  ids: boolean;
}

/** A unix ms of an output time (local RFC3339, second-precise); -1 for none. */
function ms(value: unknown): number {
  const t = Date.parse(text(value));
  return Number.isNaN(t) ? -1 : t;
}

function noteCursor(value: unknown): NativeNoteCursor | undefined {
  const c = rec(value);
  return text(c.postId) ? { postId: text(c.postId), updatedTime: String(c.updatedTime ?? '') } : undefined;
}

function cursorText(c: NativeNoteCursor): string {
  return `${c.postId}:${c.updatedTime}`;
}

// The n-th latest creation time among the notes (n <= their number).
function nthCreated(notes: readonly Record<string, unknown>[], n: number): number {
  const ts = notes.map((note) => ms(note.created_at)).sort((a, b) => a - b);
  return ts[ts.length - n];
}

/**
 * A group's notes, the newest created first: line-cli's listNotes. LINE lists notes by when they
 * last changed, so pages are read until no unread note can be among the newest `limit` created.
 * Output times are second-precise, so a page that ends in the same second as the cut is read on
 * (line-cli compares milliseconds): that costs a page, never a note.
 */
export async function listNotes(run: TimelineRun, q: NotesQuery): Promise<TimelineAnswer> {
  const limit = clampLimit(q.limit, DEFAULT_NOTES_LIMIT, MAX_NOTES_LIMIT);
  const comments = Math.min(Math.max(q.comments, 0), MAX_NOTE_INLINE_COMMENTS);
  const notes: string[] = [];
  const cands: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  let chat = q.chat;
  let cur = q.cursor;
  const rerun = (c: NativeNoteCursor): string => `to read on, rerun with ${TOOL_WORDS.cursor} ${cursorText(c)} (and the same ${TOOL_WORDS.since}/${TOOL_WORDS.until})`;
  for (let page = 0; ; page++) {
    if (page === MAX_NOTE_PAGES && cur) {
      notes.push(`note: stopped after ${MAX_NOTE_PAGES} pages of notes, so older ones may be missing; ${rerun(cur)}`);
      break;
    }
    if (page > 0 && cur && run.spent()) {
      notes.push(`note: stopped reading notes from LINE's server after ${BUDGET_SECONDS} seconds, the most one call of ${TOOL_WORDS.notes} spends there, so older ones may be missing; ${rerun(cur)}`);
      break;
    }
    const reply = await run.call({
      op: 'notes', chat, tool: TOOL_WORDS.notes,
      params: { comments, ids: true, ...(cur ? { cursor: cur } : {}), ...(q.sinceMs ? { since: q.sinceMs } : {}), ...(q.untilMs ? { until: q.untilMs } : {}) },
    });
    chat = reply.chat.chat_id;
    notes.push(...reply.notes);
    const items = recs(reply.result);
    let fresh = 0;
    let oldest = -1;
    for (const item of items) {
      const id = text(item.id);
      if (seen.has(id)) continue;
      seen.add(id);
      fresh++;
      const t = ms(item.updated_at || item.created_at);
      if (oldest < 0 || t < oldest) oldest = t;
      cands.push(item);
    }
    const next = noteCursor(reply.next);
    // The core leaves its page's notes outside since/until out, so a page can show none and go on.
    const done = !next || (items.length > 0 && fresh === 0)
      || (fresh > 0 && cands.length >= limit && oldest < nthCreated(cands, limit));
    if (done) break;
    cur = next;
  }
  const sorted = cands.map((note, i) => ({ note, i, t: ms(note.created_at) }))
    .sort((a, b) => b.t - a.t || a.i - b.i)
    .slice(0, limit)
    .map((entry) => entry.note);
  const out = trimAuthorIds(sorted, q.ids);
  if (out.length >= limit) {
    const oldestShown = text(out[out.length - 1].created_at);
    const keep = q.cursor ? ` and the same ${TOOL_WORDS.cursor}` : '';
    notes.push(limitNote(out.length, limit, `older: rerun with ${TOOL_WORDS.until} ${oldestShown}${keep} (notes created in that second repeat; dedupe by id)`));
  }
  return { value: out, notes };
}

// Comments read in the server's order run from newer to older: the first and the last that differ
// in time say which way. The core sorts each page oldest first, so this reads the order of the
// pages, which shows only once a second page is in. A known cost against line-cli: on a server that
// pages newest first, line-cli stops after a first page that holds the wanted comments, while this
// reads one page more (one more `note` op, the pause and its share of the budget) before it stops;
// the comments shown are the same. Stopping after page 1 without knowing the order would show the
// oldest comments on a server that pages oldest first. Closing it needs the core to keep the
// server's order or say it (an ABI change in linecli).
function newestFirst(comments: readonly Record<string, unknown>[]): boolean {
  if (comments.length < 2) return false;
  const first = ms(comments[0].created_at);
  for (let i = comments.length - 1; i > 0; i--) {
    const t = ms(comments[i].created_at);
    if (t !== first) return t < first;
  }
  return false;
}

// `obj` with `key` set to `value`: in its place when it has one, else before `before`.
function withField(obj: Record<string, unknown>, key: string, value: unknown, before: string): Record<string, unknown> {
  if (key in obj || !(before in obj)) return { ...obj, [key]: value };
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === before) out[key] = value;
    out[k] = v;
  }
  return out;
}

export interface NoteQuery {
  chat: string;
  id: string;
  /** -1: no comments (comments: 0 given); 0: the default. */
  comments: number;
  ids: boolean;
}

/** One note with its newest comments, oldest first: line-cli's getNote. */
export async function getNote(run: TimelineRun, q: NoteQuery): Promise<TimelineAnswer> {
  const want = q.comments < 0 ? 0 : clampLimit(q.comments, DEFAULT_NOTE_COMMENTS, MAX_NOTE_COMMENTS);
  const notes: string[] = [];
  const first = await run.call({ op: 'note', chat: q.chat, tool: TOOL_WORDS.notes, params: { postId: q.id, comments: want, ids: true } });
  notes.push(...first.notes);
  let note = rec(first.result);
  const comments = recs(note.comments);
  const seen = new Set(comments.map((c) => text(c.id)));
  let next = text(first.next);
  for (let page = 1; want > 0 && next && !(comments.length >= want && newestFirst(comments)); page++) {
    if (page === MAX_COMMENT_PAGES) {
      notes.push(`note: stopped after ${MAX_COMMENT_PAGES} pages of comments on note ${q.id}`);
      break;
    }
    if (run.spent()) {
      notes.push(`note: stopped reading comments on note ${q.id} from LINE's server after ${BUDGET_SECONDS} seconds, the most one call of ${TOOL_WORDS.notes} spends there`);
      break;
    }
    const reply = await run.call({ op: 'note', chat: first.chat.chat_id, tool: TOOL_WORDS.notes, params: { postId: q.id, comments: want, commentCursor: next, ids: true } });
    notes.push(...reply.notes);
    const fresh = recs(rec(reply.result).comments).filter((c) => !seen.has(text(c.id)));
    if (fresh.length === 0) break;
    fresh.forEach((c) => seen.add(text(c.id)));
    comments.push(...fresh);
    next = text(reply.next);
  }
  const kept = comments.map((c, i) => ({ c, i, t: ms(c.created_at) })).sort((a, b) => a.t - b.t || a.i - b.i).map((entry) => entry.c).slice(-want || comments.length);
  if (kept.length > 0) note = withField(note, 'comments', kept, 'from_me');
  note = trimAuthorIds([note], q.ids)[0];
  const count = typeof note.comment_count === 'number' ? note.comment_count : 0;
  const shownWant = clampLimit(q.comments, DEFAULT_NOTE_COMMENTS, MAX_NOTE_COMMENTS);
  if (q.comments >= 0 && kept.length < count && kept.length >= shownWant) {
    notes.push(`note: the note has ${count} comments and ${kept.length} are shown (the newest); raise ${TOOL_WORDS.comments} (max ${MAX_NOTE_COMMENTS})`);
  }
  return { value: note, notes };
}

/** A group's albums: line-cli's listAlbums (at most 20 pages, no note when it stops there). */
export async function listAlbums(run: TimelineRun, chat: string): Promise<TimelineAnswer> {
  const out: Record<string, unknown>[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  let cursor = '';
  for (let page = 0; page < MAX_PHOTO_PAGES; page++) {
    if (page > 0 && run.spent()) {
      notes.push(`note: stopped reading albums from LINE's server after ${BUDGET_SECONDS} seconds, the most one call of ${TOOL_WORDS.albums} spends there, so some may be missing`);
      break;
    }
    const reply = await run.call({ op: 'albums', chat, tool: TOOL_WORDS.albums, params: cursor ? { cursor } : {} });
    chat = reply.chat.chat_id;
    notes.push(...reply.notes);
    let fresh = 0;
    for (const album of recs(reply.result)) {
      if (seen.has(text(album.id))) continue;
      seen.add(text(album.id));
      fresh++;
      out.push(album);
    }
    cursor = text(reply.next);
    if (!cursor || fresh === 0) break;
  }
  return { value: out, notes };
}

export interface AlbumPhotos {
  chat: TimelineChat;
  /** The photos as line-cli shapes them, every uploader_id still in. */
  photos: Record<string, unknown>[];
  /** What download_item needs, by photo id. */
  objects: Map<string, NativeTimelineObject>;
  notes: string[];
}

/** Up to `limit` photos of an album, newest first: line-cli's fetchPhotos. */
export async function fetchPhotos(run: TimelineRun, chat: string, albumId: string, limit: number, tool: string): Promise<AlbumPhotos> {
  const photos: Record<string, unknown>[] = [];
  const objects = new Map<string, NativeTimelineObject>();
  const notes: string[] = [];
  const seen = new Set<string>();
  let cursor = '';
  let resolved: TimelineChat | undefined;
  for (let page = 0; ; page++) {
    if (page === MAX_PHOTO_PAGES) {
      notes.push(`note: stopped after ${MAX_PHOTO_PAGES} pages of photos of album ${albumId}`);
      break;
    }
    if (page > 0 && run.spent()) {
      notes.push(`note: stopped reading the photos of album ${albumId} from LINE's server after ${BUDGET_SECONDS} seconds, the most one call of ${tool} spends there`);
      break;
    }
    const reply = await run.call({
      op: 'album_photos', chat: resolved?.chat_id ?? chat, tool,
      params: { albumId, limit: ALBUM_PHOTO_PAGE, ids: true, ...(cursor ? { cursor } : {}) },
    });
    resolved = reply.chat;
    notes.push(...reply.notes);
    for (const object of reply.objects) objects.set(object.id, object);
    let fresh = 0;
    for (const photo of recs(reply.result)) {
      if (seen.has(text(photo.id))) continue;
      seen.add(text(photo.id));
      fresh++;
      photos.push(photo);
    }
    cursor = text(reply.next);
    if (photos.length >= limit || !cursor || fresh === 0) break;
  }
  return { chat: resolved as TimelineChat, photos: photos.slice(0, limit), objects, notes };
}

/** An album's photos, newest first: line-cli's albums <chat> --id. */
export async function listAlbumPhotos(run: TimelineRun, chat: string, albumId: string, limit: number, ids: boolean): Promise<TimelineAnswer> {
  const lim = clampLimit(limit, DEFAULT_ALBUM_PHOTOS_LIMIT, MAX_ALBUM_PHOTOS_LIMIT);
  const got = await fetchPhotos(run, chat, albumId, lim, TOOL_WORDS.albums);
  const notes = [...got.notes, limitNote(got.photos.length, lim, `raise ${TOOL_WORDS.limit} (max ${MAX_ALBUM_PHOTOS_LIMIT})`)].filter(Boolean);
  return { value: trimUploaderIds(got.photos, ids), notes };
}
