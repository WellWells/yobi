/**
 * line_download_note_media and line_download_album: line-cli's notes download and albums download.
 * A read op lists the photos and videos with what the core needs to fetch each one; then one
 * download_item per file writes it to a hidden temporary file in Downloads/Yobi, which is named and
 * placed here by line_download's rules (`<time>_<id><ext>`, an identical file reused, a different
 * one kept beside a "(2)") and noted for the Downloads/Yobi cleanup. When Windows blocks the
 * connection the rest are skipped, not retried.
 */
import { open, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { isLineError, LineError } from './errors';
import { blockedNote } from './lineDownload';
import { downloadFileName, ensureOutputDir, errorText, placeDownload, safeFileName } from './lineMediaFiles';
import { omitEmpty, type DownloadResult } from './lineMediaRows';
import { limitNote, TOOL_WORDS } from './lineNotes';
import { dropSenderIds } from './lineOutput';
import { DEFAULT_ALBUM_PHOTOS_LIMIT, fetchPhotos, MAX_ALBUM_PHOTOS_LIMIT, type TimelineAnswer } from './lineTimelineRead';
import { clampLimit, rec, recs, text, TIMELINE_BUDGET_MS, type TimelineRun } from './lineTimelineRun';
import type { TimelineChat } from './lineTimeline';
import type { NativeTimelineParams } from './nativeContract';
import { adaptTimelineMessage } from './nativeMessageAdapt';

interface Job {
  res: DownloadResult;
  /** The download_item params; absent = nothing to fetch (res already says why). */
  params?: NativeTimelineParams;
}

let tempCounter = 0;

async function readHead(path: string): Promise<Buffer> {
  const fh = await open(path, 'r');
  try {
    const buf = Buffer.alloc(16);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

/** A saved photo's or video's name, as line-cli names it: a video's ISO box makes it .mp4. */
export function timelineFileName(sentAt: string, id: string, head: Buffer): string {
  const name = downloadFileName(sentAt, safeFileName(id), '', head);
  return name.endsWith('.bin') && head.length >= 12 && head.subarray(4, 8).toString('latin1') === 'ftyp' ? `${name.slice(0, -4)}.mp4` : name;
}

// The download of one job; `blocked` carries a refusal over to the jobs after it.
async function fetchJob(run: TimelineRun, chat: TimelineChat, tool: string, job: Job, dir: string, state: { blocked: string; saved: string[] }): Promise<DownloadResult> {
  const { res, params } = job;
  if (!params) return res;
  if (state.blocked) return { ...res, status: 'http_error', note: `skipped: ${state.blocked}` };
  const targetPath = join(dir, `.yobi-dl-${process.pid}-${tempCounter++}.part`);
  const dropTemp = (): Promise<void> => rm(targetPath, { force: true }).catch(() => undefined);
  let reply;
  try {
    reply = await run.call({ op: 'download_item', chat: chat.chat_id, tool, params: { ...params, targetPath } });
  } catch (err) {
    await dropTemp();
    // A missing or broken core fails every file the same way: the rest are skipped.
    if (isLineError(err) && (err.code === 'NATIVE_CORE_UNAVAILABLE' || err.code === 'UNSUPPORTED_PLATFORM')) state.blocked = errorText(err);
    return { ...res, status: 'http_error', note: errorText(err) };
  }
  const out = rec(reply.result);
  if (out.status !== 'downloaded') {
    await dropTemp();
    if (out.status === 'blocked') {
      // Worded as line_download words it.
      state.blocked = blockedNote(run.host.exePath);
      return { ...res, status: 'http_error', note: state.blocked };
    }
    return { ...res, status: 'http_error', note: adaptTimelineMessage(text(out.reason) || `unexpected native status: ${String(out.status)}`) };
  }
  try {
    const finalPath = await placeDownload(targetPath, join(dir, timelineFileName(res.sent_at ?? '', res.id, await readHead(targetPath))));
    state.saved.push(finalPath);
    return { ...res, status: 'downloaded', saved_as: finalPath, bytes: typeof out.bytes === 'number' ? out.bytes : 0 };
  } catch (err) {
    await dropTemp();
    return { ...res, status: 'write_failed', note: `write failed: ${errorText(err)}` };
  }
}

// Runs the jobs in order within the time budget; the folder is made only when one has a file.
async function fetchJobs(run: TimelineRun, chat: TimelineChat, tool: string, jobs: Job[], again: string): Promise<TimelineAnswer> {
  if (!jobs.some((job) => job.params)) return { value: jobs.map((job) => omitEmpty(job.res)), notes: [] };
  const folder = await run.host.downloads();
  const dir = await ensureOutputDir(folder.dir);
  const state = { blocked: '', saved: [] as string[] };
  const rows: DownloadResult[] = [];
  const notes: string[] = [];
  let fetched = 0;
  for (const [i, job] of jobs.entries()) {
    if (job.params && fetched > 0 && !state.blocked && run.spent()) {
      notes.push(`note: stopped after ${i} of ${jobs.length} files: one call of ${tool} spends at most ${TIMELINE_BUDGET_MS / 1000} seconds on LINE's server; ${again}`);
      break;
    }
    if (job.params) fetched++;
    rows.push(omitEmpty(await fetchJob(run, chat, tool, job, dir, state)));
  }
  if (state.saved.length > 0) await folder.record(state.saved).catch(() => undefined);
  return { value: rows, notes };
}

function chatName(chat: TimelineChat): string {
  return chat.name || chat.chat_id;
}

/**
 * A note's photos and videos: line-cli's notes download. One known difference: line-cli also lists
 * a medium that is neither a photo nor a video as {status: unsupported, note: "not a photo or
 * video"}, but the core's `note` op leaves such media out of both `objects` and the note's media,
 * so they cannot be listed here and a note holding only those gets the "has no photos or videos"
 * note instead. Closing it needs the core to name them (an ABI change in linecli).
 */
export async function downloadNoteMedia(run: TimelineRun, chat: string, id: string): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.notesDownload;
  const reply = await run.call({ op: 'note', chat, tool, params: { postId: id, comments: 0, ids: true } });
  const note = rec(reply.result);
  const types = new Map(recs(note.media).map((m) => [text(m.id), text(m.type)]));
  const jobs: Job[] = reply.objects.map((object) => ({
    res: {
      id: object.id, chat_id: reply.chat.chat_id, chat_name: chatName(reply.chat), type: types.get(object.id) || 'file',
      sender: text(note.author), sender_id: text(note.author_id), sent_at: text(note.created_at), from_me: note.from_me === true, status: 'downloaded',
    },
    params: { kind: 'note_media', objectId: object.id, svc: object.svc, sid: object.sid },
  }));
  const notes = [...reply.notes];
  if (jobs.length === 0) notes.push(`note: note ${id} has no photos or videos`);
  const got = await fetchJobs(run, reply.chat, tool, jobs, `call ${tool} again for the rest (the files already saved are reused)`);
  return { value: dropSenderIds(got.value as DownloadResult[], false), notes: [...notes, ...got.notes] };
}

/** An album's photos: those named in `photoIds`, or the newest `limit` (line-cli's albums download). */
export async function downloadAlbum(run: TimelineRun, chat: string, albumId: string, photoIds: readonly string[], limit: number): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.albumsDownload;
  const lim = clampLimit(limit, DEFAULT_ALBUM_PHOTOS_LIMIT, MAX_ALBUM_PHOTOS_LIMIT);
  const got = await fetchPhotos(run, chat, albumId, photoIds.length > 0 ? MAX_ALBUM_PHOTOS_LIMIT : lim, tool);
  let photos = got.photos;
  if (photoIds.length > 0) {
    const byId = new Map(photos.map((photo) => [text(photo.id), photo]));
    photos = photoIds.map((id) => {
      const photo = byId.get(id);
      if (!photo) {
        throw new LineError('INVALID_ARGUMENT', adaptTimelineMessage(`album ${albumId} has no photo ${id} among its newest ${MAX_ALBUM_PHOTOS_LIMIT}; list them with 'line albums ${got.chat.chat_id} --id ${albumId}'`));
      }
      return photo;
    });
  }
  const jobs: Job[] = photos.map((photo) => {
    const res: DownloadResult = {
      id: text(photo.id), chat_id: got.chat.chat_id, chat_name: chatName(got.chat), type: text(photo.type),
      sender: text(photo.uploader), sender_id: text(photo.uploader_id), sent_at: text(photo.created_at), from_me: photo.from_me === true, status: 'downloaded',
    };
    const object = got.objects.get(res.id);
    if (!object?.oid) return { res: { ...res, status: 'no_oid', note: 'the photo has no server object id' } };
    return { res, params: { kind: 'album_photo', albumId, oid: object.oid, svc: object.svc, sid: object.sid } };
  });
  const out = await fetchJobs(run, got.chat, tool, jobs, `download the rest with ${TOOL_WORDS.photo} set to their ids (from ${TOOL_WORDS.albums} with ${TOOL_WORDS.id} ${albumId})`);
  const rows = out.value as DownloadResult[];
  const notes = [...got.notes, ...out.notes];
  if (photoIds.length === 0) {
    const note = limitNote(rows.length, lim, `raise ${TOOL_WORDS.limit} (max ${MAX_ALBUM_PHOTOS_LIMIT}), or name photos with ${TOOL_WORDS.photo}`);
    if (note) notes.push(note);
  }
  return { value: dropSenderIds(rows, false), notes };
}
