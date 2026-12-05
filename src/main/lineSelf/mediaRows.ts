import { downloadedPath } from '../line/lineLocalFile';
import { metaNumber, metaString, parseMeta } from '../line/lineMessageParts';
import { targetMessage } from '../line/lineSendReply';
import type { LineReader } from '../line/reader';
import type { ParsedMessage } from '../line/schema';

export const LINE_SELF_MEDIA_WINDOW_MS = 2 * 60_000;
export const LINE_SELF_ALBUM_MAX = 10;
const MESSAGE_TABLE = '_message';
const ALBUM_ROWS = 50;

export type LineSelfMediaKind = 'image' | 'video' | 'audio' | 'file';

const MEDIA_KINDS: ReadonlySet<string> = new Set<LineSelfMediaKind>(['image', 'video', 'audio', 'file']);
const PREVIOUS_KINDS: ReadonlySet<string> = new Set<LineSelfMediaKind>(['image', 'file']);

export interface LineSelfMediaRow {
  id: string;
  kind: LineSelfMediaKind;
  fileName?: string;
  sizeBytes?: number;
  localPath?: string;
}

export interface LineSelfMediaRef {
  rows: LineSelfMediaRow[];
  senderId: string;
  senderName: string;
  text: string;
  quoted: boolean;
}

export interface LineSelfMediaRequest {
  chatId: string;
  userId: string;
  messageId: string;
  sentAt: number;
  replyToId?: string;
  sentByBot?: (id: string) => boolean;
}

function mediaRow(message: ParsedMessage, row: Record<string, unknown> | undefined): LineSelfMediaRow | null {
  if (!message.id || !MEDIA_KINDS.has(message.type)) return null;
  const kind = message.type as LineSelfMediaKind;
  const out: LineSelfMediaRow = { id: message.id, kind };
  if (message.filename) out.fileName = message.filename;
  if (typeof message.file_size === 'number') out.sizeBytes = message.file_size;
  if (kind === 'file' && row) {
    const info = parseMeta(String(row._contentInfo ?? ''));
    const recorded = metaNumber(info, 'downloadedFileSize');
    const saved = downloadedPath(metaString(info, 'downloadedPath'), recorded, message.file_size ?? null);
    if (saved) {
      out.localPath = saved;
      if (out.sizeBytes === undefined && recorded !== null) out.sizeBytes = recorded;
    }
  }
  return out;
}

function storedRow(reader: LineReader, chatId: string, id: string): Record<string, unknown> | undefined {
  return reader.access().get(`SELECT * FROM ${MESSAGE_TABLE} WHERE _id = ? AND _chatId = ?`, [id, chatId]);
}

function albumWindow(photos: readonly LineSelfMediaRow[], about: LineSelfMediaRow): LineSelfMediaRow[] {
  const at = photos.findIndex((photo) => photo.id === about.id);
  if (at < 0) return [...photos.slice(0, LINE_SELF_ALBUM_MAX - 1), about];
  const start = Math.max(0, at - (LINE_SELF_ALBUM_MAX - 1));
  return photos.slice(start, start + LINE_SELF_ALBUM_MAX);
}

function albumRows(reader: LineReader, chatId: string, first: ParsedMessage, firstRow: LineSelfMediaRow): LineSelfMediaRow[] {
  const gid = first.album?.id ?? '';
  const senderId = first.sender_id ?? '';
  if (!/^[0-9]+$/.test(gid) || !senderId) return [firstRow];
  const access = reader.access();
  const parse = access.parser();
  const rows = access.all(
    `SELECT * FROM ${MESSAGE_TABLE} WHERE _chatId = ? AND _from = ? AND _contentType = 1 AND _contentMetadata LIKE ? ORDER BY _createdTime ASC LIMIT ?`,
    [chatId, senderId, `%${gid}%`, ALBUM_ROWS],
  );
  const photos = rows
    .map((row) => parse(row))
    .filter((message) => message.type === 'image' && message.album?.id === gid && message.id)
    .sort((a, b) => (a.album?.index ?? 0) - (b.album?.index ?? 0))
    .flatMap((message) => mediaRow(message, undefined) ?? []);
  return photos.length > 0 ? albumWindow(photos, firstRow) : [firstRow];
}

function refOf(reader: LineReader, chatId: string, message: ParsedMessage, quoted: boolean): LineSelfMediaRef | null {
  const id = message.id ?? '';
  const row = mediaRow(message, storedRow(reader, chatId, id));
  if (!row) return null;
  const name = message.sender && message.sender !== message.sender_id ? message.sender : '';
  return {
    rows: row.kind === 'image' && message.album ? albumRows(reader, chatId, message, row) : [row],
    senderId: message.sender_id ?? '',
    senderName: name,
    text: row.kind === 'file' ? (message.content ?? '').trim() : '',
    quoted,
  };
}

function quotedMedia(reader: LineReader, req: LineSelfMediaRequest): LineSelfMediaRef | null {
  if (!req.replyToId) return null;
  let message: ParsedMessage;
  try {
    message = targetMessage(reader, req.chatId, req.replyToId, 'reply_to', 'replied to').message;
  } catch {
    return null;
  }
  return refOf(reader, req.chatId, message, true);
}

function previousMedia(reader: LineReader, req: LineSelfMediaRequest): LineSelfMediaRef | null {
  const access = reader.access();
  const row = access.get(
    `SELECT * FROM ${MESSAGE_TABLE} WHERE _chatId = ? AND _from = ? AND _id <> ? AND _createdTime <= ? ORDER BY _createdTime DESC, length(_id) DESC, _id DESC LIMIT 1`,
    [req.chatId, req.userId, req.messageId, req.sentAt],
  );
  if (!row) return null;
  const at = Number(row._createdTime) || 0;
  if (req.sentAt - at > LINE_SELF_MEDIA_WINDOW_MS) return null;
  const message = access.parser()(row);
  if (!PREVIOUS_KINDS.has(message.type) || message.undecryptable) return null;
  if (message.id && req.sentByBot?.(message.id)) return null;
  return refOf(reader, req.chatId, message, false);
}

export function requestMedia(reader: LineReader, req: LineSelfMediaRequest): LineSelfMediaRef | null {
  if (req.replyToId) return quotedMedia(reader, req);
  return previousMedia(reader, req);
}
