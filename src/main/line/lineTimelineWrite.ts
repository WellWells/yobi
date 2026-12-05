import { createHash } from 'node:crypto';
import { isLineError, LineError } from './errors';
import { newClientMessageID } from './lineClientId';
import { underClaimLock } from './lineSend';
import { appendSendLog, dryRunDuplicate, outcome, recentDuplicate, RESULT_PENDING, type SendLogEntry } from './lineSendLog';
import { TOOL_WORDS } from './lineNotes';
import { fetchPhotos, listAlbums, MAX_ALBUM_PHOTOS_LIMIT, type TimelineAnswer } from './lineTimelineRead';
import { rec, recs, text, type TimelineRun } from './lineTimelineRun';
import type { NativeTimelineParams, NativeTimelineWriteOp } from './nativeContract';
import { adaptTimelineMessage } from './nativeMessageAdapt';

export function timelineKey(action: string, target: string, value: string): string {
  return createHash('sha256').update(`${action}\0${target}\0${value}`, 'utf-8').digest('hex');
}

export interface TimelineDup {
  what: string;
  check: string;
}

export interface LogClock {
  readonly host: { now(): number };
}

export class TimelineLog {
  private readonly entry: SendLogEntry;

  constructor(
    private readonly run: LogClock,
    private readonly dir: string,
    entry: Omit<SendLogEntry, 'result' | 'client_message_id' | 'sha256' | 'length'> & { sha256?: string; length?: number },
  ) {
    this.entry = { sha256: '', length: 0, ...entry, result: '', client_message_id: newClientMessageID() };
  }

  async claim(dup: TimelineDup | null, alsoKeys: readonly string[] = []): Promise<void> {
    await underClaimLock(async () => {
      if (dup) {
        const prior = await firstRecent(recentDuplicate, this.dir, this.entry.to, this.entry.action ?? '', [this.entry.sha256, ...alsoKeys], this.run.host.now());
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

  async finish(err: unknown, serverId: string, notes: string[]): Promise<void> {
    const result = err === undefined ? 'OK' : isLineError(err) ? err.code : 'ERROR';
    try {
      await appendSendLog(this.dir, { ...this.entry, result, time: '', ...(serverId ? { server_message_id: serverId } : {}) }, this.run.host.now());
    } catch (logErr) {
      notes.push(`note: could not write the send log: ${logErr instanceof Error ? logErr.message : String(logErr)}`);
    }
  }
}

async function firstRecent(find: typeof recentDuplicate, dir: string, to: string, action: string, keys: readonly string[], now: number): Promise<SendLogEntry | null> {
  for (const key of keys) {
    const prior = await find(dir, { to, action, sha256: key }, now);
    if (prior) return prior;
  }
  return null;
}

export async function duplicateWarning(run: LogClock, dir: string, to: string, action: string, key: string, dup: TimelineDup, alsoKeys: readonly string[] = []): Promise<string> {
  const prior = await firstRecent(dryRunDuplicate, dir, to, action, [key, ...alsoKeys], run.host.now());
  if (!prior) return '';
  return adaptTimelineMessage(`note: ${dup.what} went to this group at ${prior.time} (${outcome(prior)}); a real run will be refused with DUPLICATE_SEND unless --allow-duplicate (check with '${dup.check}')`);
}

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
  id?: string;
  comment?: string;
  message?: string;
  dryRun: boolean;
  allowDuplicate?: boolean;
}

type NoteTextOp = 'note_add' | 'note_comment' | 'note_edit';

const NOTE_TEXT_WRITES: Readonly<Record<NoteTextOp, { tool: string; what: string; idKey: string }>> = {
  note_add: { tool: TOOL_WORDS.notesAdd, what: 'the same note', idKey: 'post_id' },
  note_comment: { tool: TOOL_WORDS.notesComment, what: 'the same comment', idKey: 'comment_id' },
  note_edit: { tool: TOOL_WORDS.notesEdit, what: 'the same edit', idKey: 'post_id' },
};

export async function writeNoteText(run: TimelineRun, op: NoteTextOp, w: NoteWrite): Promise<TimelineAnswer> {
  const { tool, what, idKey } = NOTE_TEXT_WRITES[op];
  const postId = w.id ?? '';
  const params: NativeTimelineParams = { text: w.message ?? '', ...(op === 'note_add' ? {} : { postId }) };
  const preview = await run.call({ op, chat: w.to, tool, params: { ...params, dryRun: true } });
  const chatId = preview.chat.chat_id;
  const sent = text(rec(preview.result).text);
  const key = timelineKey(op, op === 'note_add' ? '' : postId, sent);
  const dup: TimelineDup = { what, check: op === 'note_add' ? `line notes ${chatId}` : `line notes ${chatId} --id ${postId}` };
  const dir = await run.host.storeDir();
  if (w.dryRun) {
    const warning = w.allowDuplicate ? '' : await duplicateWarning(run, dir, chatId, op, key, dup);
    return { value: preview.result, notes: [...preview.notes, ...(warning ? [warning] : [])] };
  }
  const log = new TimelineLog(run, dir, { to: chatId, action: op, ...(postId ? { message_id: postId } : {}), sha256: key, length: [...sent].length });
  return loggedWrite(run, log, w.allowDuplicate ? null : dup, { op, chat: chatId, tool, params }, idKey);
}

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

export async function deleteAlbum(run: TimelineRun, w: AlbumDelete): Promise<TimelineAnswer> {
  const op = w.photos.length > 0 ? 'photo_delete' : 'album_delete';
  const params: NativeTimelineParams = { albumId: w.id, ...(w.photos.length > 0 ? { photos: w.photos } : {}) };
  if (w.dryRun && w.photos.length > 0) return previewPhotoDelete(run, w, params);
  return deleteWrite(run, op, TOOL_WORDS.albumsDelete, w.to, params, w.dryRun, w.id, w.photos.length);
}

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

async function deleteWrite(run: TimelineRun, op: NativeTimelineWriteOp, tool: string, to: string, params: NativeTimelineParams, dryRun: boolean, target: string, length = 0): Promise<TimelineAnswer> {
  if (dryRun) {
    const reply = await run.call({ op, chat: to, tool, params: { ...params, dryRun: true } });
    return { value: reply.result, notes: reply.notes };
  }
  const chat = await run.host.chat(to, true, tool);
  const log = new TimelineLog(run, await run.host.storeDir(), { to: chat.chat_id, action: op, message_id: target, length });
  return loggedWrite(run, log, null, { op, chat: chat.chat_id, tool, params }, '');
}
