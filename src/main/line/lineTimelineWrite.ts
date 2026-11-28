/**
 * Writing to a group's notes and albums as the user: line-cli's notes add / comment / delete and
 * albums delete. The core makes the call and answers whether it reached LINE; the send log and its
 * duplicate guard stay here, as line_send keeps them: a PENDING line before the write, its outcome
 * after, never the text. A note, a comment or a set of album photos that went to the group within
 * ten minutes is refused as DUPLICATE_SEND unless allow_duplicate; deletes are never refused. The
 * keys hash the op with its target, so a chat message with the same words is not a duplicate.
 */
import { createHash } from 'node:crypto';
import { isLineError, LineError } from './errors';
import { newClientMessageID } from './lineClientId';
import { underClaimLock } from './lineSend';
import { appendSendLog, outcome, recentDuplicate, RESULT_PENDING, type SendLogEntry } from './lineSendLog';
import { TOOL_WORDS } from './lineNotes';
import { fetchPhotos, listAlbums, MAX_ALBUM_PHOTOS_LIMIT, type TimelineAnswer } from './lineTimelineRead';
import { rec, recs, text, type TimelineRun } from './lineTimelineRun';
import type { NativeTimelineParams, NativeTimelineWriteOp } from './nativeContract';
import { adaptTimelineMessage } from './nativeMessageAdapt';

/** The send-log hash of a notes or albums write, as line-cli keys it. */
export function timelineKey(action: string, target: string, value: string): string {
  return createHash('sha256').update(`${action}\0${target}\0${value}`, 'utf-8').digest('hex');
}

/** What a write is called in its DUPLICATE_SEND error, and the line-cli command that shows it. */
export interface TimelineDup {
  what: string;
  check: string;
}

/** The send log of one write: claimed (duplicate check, PENDING), then finished with its outcome. */
export class TimelineLog {
  private readonly entry: SendLogEntry;

  constructor(
    private readonly run: TimelineRun,
    private readonly dir: string,
    entry: Omit<SendLogEntry, 'result' | 'client_message_id' | 'sha256' | 'length'> & { sha256?: string; length?: number },
  ) {
    this.entry = { sha256: '', length: 0, ...entry, result: '', client_message_id: newClientMessageID() };
  }

  /**
   * Refuses a duplicate (unless `dup` is null) and logs the write as PENDING; on error nothing was
   * sent. `alsoKeys` are other send-log keys that count as the same write (one photo of a set).
   */
  async claim(dup: TimelineDup | null, alsoKeys: readonly string[] = []): Promise<void> {
    await underClaimLock(async () => {
      if (dup) {
        const prior = await firstRecent(this.dir, this.entry.to, [this.entry.sha256, ...alsoKeys], this.run.host.now());
        if (prior) {
          throw new LineError('DUPLICATE_SEND', adaptTimelineMessage(`${dup.what} was already sent, or possibly sent, to ${prior.to} at ${prior.time} (${outcome(prior)}); check with '${dup.check}' and add --allow-duplicate only if you really mean to send it again`));
        }
      }
      try {
        await appendSendLog(this.dir, { ...this.entry, result: RESULT_PENDING, time: '' }, this.run.host.now());
      } catch (err) {
        throw new LineError('SEND_FAILED', `not sent: could not write the send log: ${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }

  /** Logs how the write ended: OK, or the error's code; a note when the log cannot be written. */
  async finish(err: unknown, serverId: string, notes: string[]): Promise<void> {
    const result = err === undefined ? 'OK' : isLineError(err) ? err.code : 'ERROR';
    try {
      await appendSendLog(this.dir, { ...this.entry, result, time: '', ...(serverId ? { server_message_id: serverId } : {}) }, this.run.host.now());
    } catch (logErr) {
      notes.push(`note: could not write the send log: ${logErr instanceof Error ? logErr.message : String(logErr)}`);
    }
  }
}

// The latest write within the duplicate window under any of `keys`.
async function firstRecent(dir: string, to: string, keys: readonly string[], now: number): Promise<SendLogEntry | null> {
  for (const key of keys) {
    const prior = await recentDuplicate(dir, to, key, now);
    if (prior) return prior;
  }
  return null;
}

/** The dry-run note for a write a real run would refuse as DUPLICATE_SEND (under `key` or any of `alsoKeys`). */
export async function duplicateWarning(run: TimelineRun, dir: string, to: string, key: string, dup: TimelineDup, alsoKeys: readonly string[] = []): Promise<string> {
  const prior = await firstRecent(dir, to, [key, ...alsoKeys], run.host.now());
  if (!prior) return '';
  return adaptTimelineMessage(`note: ${dup.what} went to this group at ${prior.time} (${outcome(prior)}); a real run will be refused with DUPLICATE_SEND unless --allow-duplicate (check with '${dup.check}')`);
}

/** Runs a write that is not a dry run between its claim and its outcome; its server id is `idKey` of the plan. */
export async function loggedWrite(
  run: TimelineRun,
  log: TimelineLog,
  dup: TimelineDup | null,
  call: { op: NativeTimelineWriteOp; chat: string; tool: string; params: NativeTimelineParams },
  idKey: string,
): Promise<TimelineAnswer> {
  await log.claim(dup);
  const notes: string[] = [];
  try {
    const reply = await run.call({ ...call, params: { ...call.params, dryRun: false } });
    notes.push(...reply.notes);
    await log.finish(undefined, text(rec(reply.result)[idKey]), notes);
    return { value: reply.result, notes };
  } catch (err) {
    await log.finish(err, '', notes);
    throw err;
  }
}

export interface NoteWrite {
  to: string;
  /** The note (comments and deletes). */
  id?: string;
  /** Deletes this comment of the note instead of the note. */
  comment?: string;
  message?: string;
  dryRun: boolean;
  allowDuplicate?: boolean;
}

/** line_add_note and line_comment_note: a text note, or a comment on one. */
export async function writeNoteText(run: TimelineRun, op: 'note_add' | 'note_comment', w: NoteWrite): Promise<TimelineAnswer> {
  const tool = op === 'note_add' ? TOOL_WORDS.notesAdd : TOOL_WORDS.notesComment;
  const postId = w.id ?? '';
  const params: NativeTimelineParams = { text: w.message ?? '', ...(op === 'note_comment' ? { postId } : {}) };
  // The dry run makes no call to LINE's server: it checks the text and gives it as it would go.
  const preview = await run.call({ op, chat: w.to, tool, params: { ...params, dryRun: true } });
  const chatId = preview.chat.chat_id;
  const sent = text(rec(preview.result).text);
  const key = timelineKey(op, op === 'note_add' ? '' : postId, sent);
  const dup: TimelineDup = op === 'note_add'
    ? { what: 'the same note', check: `line notes ${chatId}` }
    : { what: 'the same comment', check: `line notes ${chatId} --id ${postId}` };
  const dir = await run.host.storeDir();
  if (w.dryRun) {
    const warning = w.allowDuplicate ? '' : await duplicateWarning(run, dir, chatId, key, dup);
    return { value: preview.result, notes: [...preview.notes, ...(warning ? [warning] : [])] };
  }
  const log = new TimelineLog(run, dir, { to: chatId, action: op, ...(postId ? { message_id: postId } : {}), sha256: key, length: [...sent].length });
  return loggedWrite(run, log, w.allowDuplicate ? null : dup, { op, chat: chatId, tool, params }, op === 'note_add' ? 'post_id' : 'comment_id');
}

/** line_delete_note: one of the user's notes, or (with comment) one of their comments on a note. */
export async function deleteNote(run: TimelineRun, w: NoteWrite): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.notesDelete;
  const op = w.comment ? 'comment_delete' : 'note_delete';
  const params: NativeTimelineParams = { postId: w.id ?? '', ...(w.comment ? { commentId: w.comment } : {}) };
  return deleteWrite(run, op, tool, w.to, params, w.dryRun, w.comment || w.id || '');
}

interface AlbumDelete {
  to: string;
  id: string;
  photos: string[];
  dryRun: boolean;
}

/** line_delete_album: a whole album, or (with photos) only those photos. */
export async function deleteAlbum(run: TimelineRun, w: AlbumDelete): Promise<TimelineAnswer> {
  const op = w.photos.length > 0 ? 'photo_delete' : 'album_delete';
  const params: NativeTimelineParams = { albumId: w.id, ...(w.photos.length > 0 ? { photos: w.photos } : {}) };
  if (w.dryRun && w.photos.length > 0) return previewPhotoDelete(run, w, params);
  return deleteWrite(run, op, TOOL_WORDS.albumsDelete, w.to, params, w.dryRun, w.id, w.photos.length);
}

// `plan` with the album's title and photo count where line-cli's TimelinePlan has them (before photos).
function withAlbum(plan: Record<string, unknown>, title: string, count: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const add = (): void => {
    if (title) out.title = title;
    if (typeof count === 'number') out.photo_count = count;
  };
  for (const [k, v] of Object.entries(plan)) {
    if (k === 'photos') add();
    out[k] = v;
  }
  if (!('photos' in plan)) add();
  return out;
}

/**
 * A dry run of deleting photos. line-cli's checks only the token, so its plan names bare ids and the
 * user would approve an irreversible delete not knowing which album it is. Yobi's reads the album
 * first, as an album delete does (its title and photo count go into the plan; an unknown album is
 * refused in the same words), and the album's photos (an id it lacks is refused, as
 * line_download_album refuses it). A Yobi-only difference from line-cli's output.
 */
async function previewPhotoDelete(run: TimelineRun, w: AlbumDelete, params: NativeTimelineParams): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.albumsDelete;
  const reply = await run.call({ op: 'photo_delete', chat: w.to, tool, params: { ...params, dryRun: true } });
  const chatId = reply.chat.chat_id;
  const albums = await listAlbums(run, chatId);
  const album = recs(albums.value).find((al) => text(al.id) === w.id);
  if (!album) throw new LineError('INVALID_ARGUMENT', adaptTimelineMessage(`the group has no album ${w.id}; list them with 'line albums ${chatId}'`));
  const got = await fetchPhotos(run, chatId, w.id, MAX_ALBUM_PHOTOS_LIMIT, tool);
  const have = new Set(got.photos.map((photo) => text(photo.id)));
  const missing = w.photos.find((id) => !have.has(id));
  if (missing) {
    throw new LineError('INVALID_ARGUMENT', adaptTimelineMessage(`album ${w.id} has no photo ${missing} among its newest ${MAX_ALBUM_PHOTOS_LIMIT}; list them with 'line albums ${chatId} --id ${w.id}'`));
  }
  return { value: withAlbum(rec(reply.result), text(album.title), album.photo_count), notes: [...reply.notes, ...albums.notes, ...got.notes] };
}

// A delete: its dry run reads what would go (and refuses what is not the user's); a real one is logged.
async function deleteWrite(run: TimelineRun, op: NativeTimelineWriteOp, tool: string, to: string, params: NativeTimelineParams, dryRun: boolean, target: string, length = 0): Promise<TimelineAnswer> {
  if (dryRun) {
    const reply = await run.call({ op, chat: to, tool, params: { ...params, dryRun: true } });
    return { value: reply.result, notes: reply.notes };
  }
  const chat = await run.host.chat(to, true, tool);
  const log = new TimelineLog(run, await run.host.storeDir(), { to: chat.chat_id, action: op, message_id: target, length });
  return loggedWrite(run, log, null, { op, chat: chat.chat_id, tool, params }, '');
}
