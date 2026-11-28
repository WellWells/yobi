/**
 * The notes and albums tools: their argument checks, in line-cli's order and words (flags named as
 * parameters, commands as tools), and the call each one makes. As everywhere in this connector, an
 * empty string is a parameter not given (models fill optional fields with ""); a parameter with
 * older names is read with timelineArg, as the action gate reads it. Ids are strings: an
 * 18-digit id sent as a number has already lost digits to JSON.
 */
import { boolArg, invalid, limitArg, stringArg } from './lineArgs';
import { timelineArg } from './lineTimelineArgs';
import { TOOL_WORDS } from './lineNotes';
import type { LineServiceLike } from './lineService';
import { goQuote } from './lineGoText';
import { addAlbumPhotos } from './lineTimelineAlbum';
import { downloadAlbum, downloadNoteMedia } from './lineTimelineDownload';
import { getNote, listAlbumPhotos, listAlbums, listNotes, type TimelineAnswer } from './lineTimelineRead';
import { checkTimelineId, isTimelineId, TimelineRun } from './lineTimelineRun';
import { deleteAlbum, deleteNote, writeNoteText } from './lineTimelineWrite';
import { parseLineRange } from './lineTimeRange';
import type { NativeNoteCursor } from './nativeContract';

type Args = Record<string, unknown>;

function given(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}

/** An id parameter: '' when not given; anything but a string is refused. */
function idArg(value: unknown, name: string, kind: string): string {
  if (!given(value)) return '';
  if (typeof value !== 'string') throw invalid(`${name} needs a ${kind} id as a string, exactly as the notes and albums tools give it`);
  return value.trim();
}

/** An id the call cannot do without (line-cli's needID). */
function needId(tool: string, name: string, value: unknown, kind: string): string {
  const id = idArg(value, name, kind);
  if (!id) throw invalid(`${tool} requires ${name} <${kind} id>`);
  checkTimelineId(name, id);
  return id;
}

/** A list parameter (photo, file): one value is a list of one; '' is no entry. */
function listArg(value: unknown, name: string, what: string): string[] {
  if (!given(value)) return [];
  return (Array.isArray(value) ? value : [value]).map((entry) => {
    if (typeof entry !== 'string') throw invalid(`${name} takes ${what}, as strings`);
    return entry.trim();
  }).filter((entry) => entry !== '');
}

function photoIds(value: unknown): string[] {
  const ids = listArg(value, TOOL_WORDS.photo, 'photo ids');
  for (const id of ids) checkTimelineId(TOOL_WORDS.photo, id);
  return ids;
}

function chatArg(args: Args, tool: string): string {
  const chat = stringArg(timelineArg(args, 'chat', 'chat_id')).trim();
  if (!chat) throw invalid(`${tool} requires a group: a chat_id or name`);
  return chat;
}

function toArg(args: Args, tool: string): string {
  const to = stringArg(timelineArg(args, 'to', 'chat', 'chat_id')).trim();
  if (!to) throw invalid(`${tool} requires ${TOOL_WORDS.to} <chat_id|exact-name>`);
  return to;
}

function messageArg(args: Args, tool: string): string {
  if (!given(args.message)) throw invalid(`${tool} requires the text: ${TOOL_WORDS.message}`);
  if (typeof args.message !== 'string') throw invalid(`${TOOL_WORDS.message} takes the text, as a string`);
  return args.message;
}

/** line-cli's notes cursor, POSTID:TIME as a note of an earlier call printed it. */
function cursorArg(value: unknown): NativeNoteCursor | undefined {
  if (!given(value)) return undefined;
  const s = stringArg(value).trim();
  const i = s.lastIndexOf(':');
  const postId = i > 0 ? s.slice(0, i) : '';
  const time = i > 0 ? s.slice(i + 1) : '';
  if (!isTimelineId(postId) || !/^\d{1,19}$/.test(time)) {
    throw invalid(`${TOOL_WORDS.cursor} needs the value a note of ${TOOL_WORDS.notes} printed (POSTID:TIME); got ${goQuote(s)}`);
  }
  return { postId, updatedTime: time };
}

async function getNotes(run: TimelineRun, args: Args): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.notes;
  const chat = chatArg(args, tool);
  const limit = limitArg(args.limit);
  const comments = limitArg(args.comments, TOOL_WORDS.comments);
  const ids = boolArg(args.ids, 'ids');
  const id = idArg(timelineArg(args, 'id', 'post_id', 'note_id'), TOOL_WORDS.id, 'note');
  if (id) {
    if (given(args.limit) || given(args.since) || given(args.until) || given(args.cursor)) {
      throw invalid(`${TOOL_WORDS.id} reads one note; ${TOOL_WORDS.limit}, ${TOOL_WORDS.since}, ${TOOL_WORDS.until} and ${TOOL_WORDS.cursor} apply to the list of notes`);
    }
    checkTimelineId(TOOL_WORDS.id, id);
    return getNote(run, { chat, id, comments: given(args.comments) && comments === 0 ? -1 : comments, ids });
  }
  const { sinceTs, untilTs } = parseLineRange(stringArg(args.since), stringArg(args.until));
  const cursor = cursorArg(args.cursor);
  return listNotes(run, {
    chat, limit, comments, ids, cursor,
    sinceMs: sinceTs > 0 ? sinceTs * 1000 : 0,
    untilMs: untilTs > 0 ? untilTs * 1000 + 999 : 0,
  });
}

async function getAlbums(run: TimelineRun, args: Args): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.albums;
  const chat = chatArg(args, tool);
  const limit = limitArg(args.limit);
  const ids = boolArg(args.ids, 'ids');
  const id = idArg(timelineArg(args, 'id', 'album_id'), TOOL_WORDS.id, 'album');
  if (!id) {
    if (given(args.limit)) throw invalid(`${TOOL_WORDS.limit} applies to the photos of one album; add ${TOOL_WORDS.id} <album id>`);
    return listAlbums(run, chat);
  }
  checkTimelineId(TOOL_WORDS.id, id);
  return listAlbumPhotos(run, chat, id, limit, ids);
}

async function downloadNote(run: TimelineRun, args: Args): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.notesDownload;
  const chat = chatArg(args, tool);
  return downloadNoteMedia(run, chat, needId(tool, TOOL_WORDS.id, timelineArg(args, 'id', 'post_id', 'note_id'), 'note'));
}

async function downloadAlbumPhotos(run: TimelineRun, args: Args): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.albumsDownload;
  const chat = chatArg(args, tool);
  const id = needId(tool, TOOL_WORDS.id, timelineArg(args, 'id', 'album_id'), 'album');
  const limit = limitArg(args.limit);
  const photos = timelineArg(args, 'photo', 'photos', 'photo_ids');
  if (given(photos) && listArg(photos, TOOL_WORDS.photo, 'photo ids').length > 0 && given(args.limit)) {
    throw invalid(`${TOOL_WORDS.photo} names the photos to download; ${TOOL_WORDS.limit} applies only without it`);
  }
  return downloadAlbum(run, chat, id, photoIds(photos), limit);
}

async function addNote(run: TimelineRun, args: Args): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.notesAdd;
  const to = toArg(args, tool);
  const message = messageArg(args, tool);
  return writeNoteText(run, 'note_add', { to, message, dryRun: boolArg(args.dry_run, 'dry_run'), allowDuplicate: boolArg(args.allow_duplicate, 'allow_duplicate') });
}

async function commentNote(run: TimelineRun, args: Args): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.notesComment;
  const to = toArg(args, tool);
  const id = needId(tool, TOOL_WORDS.id, timelineArg(args, 'id', 'post_id', 'note_id'), 'note');
  const message = messageArg(args, tool);
  return writeNoteText(run, 'note_comment', { to, id, message, dryRun: boolArg(args.dry_run, 'dry_run'), allowDuplicate: boolArg(args.allow_duplicate, 'allow_duplicate') });
}

async function removeNote(run: TimelineRun, args: Args): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.notesDelete;
  const to = toArg(args, tool);
  const id = needId(tool, TOOL_WORDS.id, timelineArg(args, 'id', 'post_id', 'note_id'), 'note');
  const raw = timelineArg(args, 'comment', 'comment_id');
  const comment = given(raw) ? needId(tool, TOOL_WORDS.comment, raw, 'comment') : '';
  return deleteNote(run, { to, id, ...(comment ? { comment } : {}), dryRun: boolArg(args.dry_run, 'dry_run') });
}

async function addPhotos(run: TimelineRun, args: Args): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.albumsAdd;
  const to = toArg(args, tool);
  const title = stringArg(args.title);
  const rawId = timelineArg(args, 'id', 'album_id');
  const files = listArg(args.file, TOOL_WORDS.file, 'the paths of photos on this computer');
  let id = '';
  if (given(title) && given(rawId)) throw invalid(`give ${TOOL_WORDS.title} for a new album or ${TOOL_WORDS.id} for an existing one, not both`);
  if (given(rawId)) {
    id = needId(tool, TOOL_WORDS.id, rawId, 'album');
    if (files.length === 0) throw invalid(`${tool} with ${TOOL_WORDS.id} needs the photos to add: ${TOOL_WORDS.file} (one path or a list)`);
  } else if (!given(title)) {
    throw invalid(`${tool} requires ${TOOL_WORDS.title} <title> for a new album or ${TOOL_WORDS.id} <album id>`);
  }
  return addAlbumPhotos(run, {
    to, files, ...(id ? { id } : { title }),
    dryRun: boolArg(args.dry_run, 'dry_run'), allowDuplicate: boolArg(args.allow_duplicate, 'allow_duplicate'),
  });
}

async function removeAlbum(run: TimelineRun, args: Args): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.albumsDelete;
  const to = toArg(args, tool);
  const id = needId(tool, TOOL_WORDS.id, timelineArg(args, 'id', 'album_id'), 'album');
  return deleteAlbum(run, { to, id, photos: photoIds(timelineArg(args, 'photo', 'photos', 'photo_ids')), dryRun: boolArg(args.dry_run, 'dry_run') });
}

const CALLS: Readonly<Record<string, (run: TimelineRun, args: Args) => Promise<TimelineAnswer>>> = {
  line_get_notes: getNotes,
  line_get_albums: getAlbums,
  line_download_note_media: downloadNote,
  line_download_album: downloadAlbumPhotos,
  line_add_note: addNote,
  line_comment_note: commentNote,
  line_delete_note: removeNote,
  line_add_album_photos: addPhotos,
  line_delete_album: removeAlbum,
};

/** Runs one of the notes and albums tools; null when `name` is not one of them. */
export function callLineTimelineTool(service: LineServiceLike, name: string, args: Args, signal?: AbortSignal): Promise<TimelineAnswer> | null {
  const call = Object.hasOwn(CALLS, name) ? CALLS[name] : undefined;
  if (!call) return null;
  return (async () => {
    if (!service.timelineHost) throw invalid('notes and albums are not available here');
    return call(new TimelineRun(service.timelineHost(), signal), args);
  })();
}
