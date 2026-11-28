/**
 * line_add_album_photos: line-cli's albums add. Every photo is checked before anything is sent (a
 * dry run of the core's album_add, which reads only the file), then, with a title, the album is
 * created, and the photos are added one call each. A run that stops part way (a photo failed, or
 * the call's time ran out) still returns the whole plan with error and message at the top: photos
 * with status sent are in the album and must never be added again, not_sent ones were not tried.
 * line-cli logs the set of photos once; as the photos go one call each here, every photo is logged
 * on its own too, so a retry of only some of them (the uncertain one among them) is still a
 * DUPLICATE_SEND within the window.
 */
import { basename } from 'node:path';
import { isLineError, LineError } from './errors';
import { hashFile } from './lineMediaFiles';
import { TOOL_WORDS } from './lineNotes';
import type { TimelineChat } from './lineTimeline';
import type { TimelineAnswer } from './lineTimelineRead';
import { rec, recs, text, TIMELINE_BUDGET_MS, type TimelineRun } from './lineTimelineRun';
import { duplicateWarning, timelineKey, TimelineLog, type TimelineDup } from './lineTimelineWrite';
import { adaptTimelineMessage } from './nativeMessageAdapt';

/** How many photos one call adds, as line-cli takes them. */
export const MAX_ALBUM_UPLOAD_FILES = 50;
// What a dry run of album_add checks the photo against when the album does not exist yet: the core
// needs an album id there, and a dry run never sends it anywhere.
const NEW_ALBUM = 'new';

export interface AlbumAdd {
  to: string;
  /** A new album with this title… */
  title?: string;
  /** …or an existing album. */
  id?: string;
  files: string[];
  dryRun: boolean;
  allowDuplicate?: boolean;
}

/** line-cli's TimelinePlan of an albums add, keys in its order, empty ones left out. */
function albumPlan(p: {
  action: string; chat: TimelineChat; albumId?: string; title?: string; files: Record<string, unknown>[]; url?: string;
  dryRun: boolean; sent: boolean; error?: string; message?: string;
}): Record<string, unknown> {
  return {
    action: p.action, to: p.chat.chat_id, to_name: p.chat.name || p.chat.chat_id, chat_type: p.chat.type || 'group',
    ...(p.albumId ? { album_id: p.albumId } : {}),
    ...(p.title ? { title: p.title } : {}),
    ...(p.files.length > 0 ? { files: p.files } : {}),
    ...(p.url ? { url: p.url } : {}),
    dry_run: p.dryRun, sent: p.sent,
    ...(p.error ? { error: p.error, message: p.message ?? '' } : {}),
  };
}

// The checked photos, as the plan lists them (status planned), with their SHA-256.
async function checkPhotos(run: TimelineRun, chat: TimelineChat, albumId: string, files: string[], allowDuplicate: boolean): Promise<{ planned: Record<string, unknown>[]; sums: string[] }> {
  const planned: Record<string, unknown>[] = [];
  const sums: string[] = [];
  const seen = new Map<string, string>();
  for (const path of files) {
    const reply = await run.call({ op: 'album_add', chat: chat.chat_id, tool: TOOL_WORDS.albumsAdd, params: { albumId, path, dryRun: true } });
    planned.push(recs(rec(reply.result).files)[0] ?? { name: basename(path), kind: 'image', bytes: 0, status: 'planned' });
    const { sha256 } = await hashFile(path);
    const prev = seen.get(sha256);
    if (prev !== undefined && !allowDuplicate) {
      throw new LineError('INVALID_ARGUMENT', adaptTimelineMessage(`the same photo is given twice (${prev} and ${path}); add --allow-duplicate only if you mean to add it twice`));
    }
    seen.set(sha256, path);
    sums.push(sha256);
  }
  return { planned, sums };
}

/** The send-log key of adding photos: the same photos (by content, in any order) to the same album. */
export function albumAddKey(albumId: string, sums: readonly string[]): string {
  return timelineKey('album_add', albumId, [...sums].sort().join(','));
}

/** Adds photos to an album, or with a title to a new one. */
export async function addAlbumPhotos(run: TimelineRun, a: AlbumAdd): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.albumsAdd;
  if (a.files.length > MAX_ALBUM_UPLOAD_FILES) {
    throw new LineError('INVALID_ARGUMENT', `too many photos: ${a.files.length} (limit ${MAX_ALBUM_UPLOAD_FILES} at a time); add them in several runs`);
  }
  const chat = await run.host.chat(a.to, true, tool);
  const title = a.title ?? '';
  const notes: string[] = [];
  // With a title the dry run checks it (and the token) before any photo is read.
  if (title) await run.call({ op: 'album_create', chat: chat.chat_id, tool, params: { title, dryRun: true } });
  const { planned, sums } = await checkPhotos(run, chat, a.id || NEW_ALBUM, a.files, a.allowDuplicate === true);
  const dir = await run.host.storeDir();
  const check = `line albums ${chat.chat_id}`;
  const createDup: TimelineDup = { what: 'an album with the same title', check };
  const createKey = timelineKey('album_create', '', title);
  if (a.dryRun) {
    const warning = a.allowDuplicate ? '' : title
      ? await duplicateWarning(run, dir, chat.chat_id, createKey, createDup)
      : await duplicateWarning(run, dir, chat.chat_id, albumAddKey(a.id ?? '', sums), { what: 'the same set of photos, or one of them,', check: `${check} --id ${a.id}` }, sums.map((sum) => albumAddKey(a.id ?? '', [sum])));
    if (warning) notes.push(warning);
    return { value: albumPlan({ action: title ? 'album_create' : 'album_add', chat, albumId: a.id, title, files: planned, dryRun: true, sent: false }), notes };
  }
  let albumId = a.id ?? '';
  let url = '';
  if (title) {
    const log = new TimelineLog(run, dir, { to: chat.chat_id, action: 'album_create', sha256: createKey, length: [...title].length });
    await log.claim(a.allowDuplicate ? null : createDup);
    try {
      const reply = await run.call({ op: 'album_create', chat: chat.chat_id, tool, params: { title } });
      notes.push(...reply.notes);
      albumId = text(rec(reply.result).album_id);
      url = text(rec(reply.result).url);
      await log.finish(undefined, albumId, notes);
    } catch (err) {
      await log.finish(err, '', notes);
      throw err;
    }
    if (a.files.length === 0) return { value: albumPlan({ action: 'album_create', chat, albumId, title, files: [], url, dryRun: false, sent: true }), notes };
  }
  const action = title ? 'album_create' : 'album_add';
  const photoKeys = sums.map((sum) => albumAddKey(albumId, [sum]));
  // A new album has no photos to repeat, so its photos skip the duplicate guard. Any one photo of
  // the set added within the window is a duplicate too: photos go one call each, so a retry of the
  // photos left after a stop is another set, yet the uncertain one among them may be in already.
  const log = new TimelineLog(run, dir, { to: chat.chat_id, action: 'album_add', message_id: albumId, sha256: albumAddKey(albumId, sums), length: a.files.length });
  try {
    await log.claim(a.allowDuplicate || title ? null : { what: 'the same set of photos, or one of them,', check: `${check} --id ${albumId}` }, photoKeys);
  } catch (err) {
    // With a title the album exists by now: as line-cli's stop(), the plan says so, nothing added.
    if (!title || !isLineError(err)) throw err;
    const unsent = planned.map((f) => ({ ...f, status: 'not_sent' }));
    return { value: albumPlan({ action, chat, albumId, title, files: unsent, url, dryRun: false, sent: true, error: err.code, message: err.message }), notes };
  }
  const files = planned.map((f) => ({ ...f }));
  let stop: LineError | undefined;
  for (const [i, path] of a.files.entries()) {
    if (stop) {
      files[i] = { ...files[i], status: 'not_sent' };
      continue;
    }
    if (i > 0 && run.spent()) {
      stop = new LineError('SEND_FAILED', `stopped after ${i} of ${a.files.length} photos: one call of ${tool} spends at most ${TIMELINE_BUDGET_MS / 1000} seconds on LINE's server; the photos with status not_sent were not added: add them with another call with ${TOOL_WORDS.id} ${albumId}`);
      files[i] = { ...files[i], status: 'not_sent' };
      continue;
    }
    // Each photo is logged on its own as well, so adding it again alone is caught.
    const photoLog = new TimelineLog(run, dir, { to: chat.chat_id, action: 'album_add', message_id: albumId, sha256: photoKeys[i], length: 1 });
    try {
      await photoLog.claim(null);
    } catch (err) {
      stop = isLineError(err) ? err : new LineError('SEND_FAILED', String(err));
      files[i] = { ...files[i], status: 'failed', error: stop.message };
      continue;
    }
    try {
      const reply = await run.call({ op: 'album_add', chat: chat.chat_id, tool, params: { albumId, path } });
      notes.push(...reply.notes);
      const plan = rec(reply.result);
      files[i] = recs(plan.files)[0] ?? { ...files[i], status: 'sent' };
      url = text(plan.url) || url;
      await photoLog.finish(undefined, '', notes);
    } catch (err) {
      stop = isLineError(err) ? err : new LineError('SEND_UNCERTAIN', err instanceof Error ? err.message : String(err));
      files[i] = { ...files[i], status: stop.code === 'SEND_UNCERTAIN' ? 'uncertain' : 'failed', error: stop.message };
      await photoLog.finish(stop, '', notes);
    }
  }
  const anySent = files.some((f) => f.status === 'sent');
  // As line-cli logs one add of several photos: OK once some went in, unless the end is unknown.
  await log.finish(stop && (stop.code === 'SEND_UNCERTAIN' || !anySent) ? stop : undefined, '', notes);
  if (stop && !anySent && !title) throw stop;
  return {
    value: albumPlan({ action, chat, albumId, title, files, url, dryRun: false, sent: true, ...(stop ? { error: stop.code, message: stop.message } : {}) }),
    notes,
  };
}
