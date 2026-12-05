import { LineError } from './errors';
import { plainKindSql, type HasColumn } from './lineSearchSql';
import { CONTENT_TYPE, contentTypeName, saneLimit, tsToIso } from './schema';

export interface MediaSource {
  all(sql: string, params?: unknown[]): Record<string, unknown>[];
  hasColumn: HasColumn;
  chatName(chatId: string): string;
  chatType(chatId: string): string;
  contacts: ReadonlyMap<string, string>;
  ownMids: ReadonlySet<string>;
  resolveChatId(arg: string): string;
}

export const DEFAULT_DOWNLOAD_LIMIT = 200;
export const DEFAULT_PREVIEW_LIMIT = 50;

export const OPEN_CHAT_MEDIA_NOTE = "open-chat media: its cached preview cannot be opened; line_download fetches the media from LINE's server";

export function officialAddress(chatType: string, chatId: string, from: string, meta: Record<string, unknown>, key: string): string {
  if (chatType !== 'official' || from !== chatId) return '';
  return metaString(meta, key);
}

export function directMediaUrl(s: string): { url: string; why: string } {
  if (!s) return { url: '', why: '' };
  let https = false;
  try {
    const u = new URL(s);
    https = u.protocol === 'https:' && u.host !== '';
  } catch {
    https = false;
  }
  return https ? { url: s, why: '' } : { url: '', why: 'the sender gave an address that is not HTTPS; Yobi does not fetch it' };
}

export type DownloadStatus = 'downloaded' | 'expired' | 'http_error' | 'decrypt_failed' | 'no_oid' | 'unsupported' | 'write_failed';
export type PreviewStatus = 'saved' | 'not_cached' | 'server_only' | 'unsupported' | 'write_failed';

export interface DownloadResult {
  id: string;
  chat_id: string;
  chat_name: string;
  type: string;
  sender: string;
  sender_id?: string;
  filename?: string;
  sent_at?: string;
  from_me?: boolean;
  status: DownloadStatus;
  saved_as?: string;
  bytes?: number;
  note?: string;
}

export interface PreviewResult {
  id: string;
  chat_id: string;
  chat_name: string;
  type: string;
  sender: string;
  sender_id?: string;
  sent_at?: string;
  from_me?: boolean;
  status: PreviewStatus;
  saved_as?: string;
  bytes?: number;
  note?: string;
}

export interface DownloadQuery {
  chat: string;
  id: string;
  sinceTs: number;
  untilTs: number;
  limit: number;
  media: boolean;
}

export interface PreviewQuery {
  chat: string;
  sinceTs: number;
  untilTs: number;
  limit: number;
}

export type DownloadFetch = '' | 'object' | 'open_chat' | 'url';

export interface DownloadJob {
  res: DownloadResult;
  fetch: DownloadFetch;
  sid: string;
  oid: string;
  keyMaterial: string;
  url: string;
}

export type PreviewFetch = '' | 'cache' | 'server' | 'address';

export interface PreviewJob {
  res: PreviewResult;
  fetch: PreviewFetch;
  ct: number;
  keyMaterial: string;
  thumbPath: string;
  sid: string;
  oid: string;
  address: string;
}

export interface PreviewReach {
  server?: boolean;
  address?: boolean;
}

const OPTIONAL_KEYS = ['sender_id', 'filename', 'sent_at', 'from_me', 'saved_as', 'bytes', 'note'] as const;

export function omitEmpty<T extends DownloadResult | PreviewResult>(row: T): T {
  const rec = row as unknown as Record<string, unknown>;
  for (const key of OPTIONAL_KEYS) {
    const v = rec[key];
    if (v === undefined || v === '' || v === 0 || v === false) delete rec[key];
  }
  return row;
}

function invalid(message: string): LineError {
  return new LineError('INVALID_ARGUMENT', message);
}

function text(v: unknown): string {
  return v === null || v === undefined ? '' : String(v);
}

function int(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function parseMeta(raw: string): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function metaString(meta: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const v = meta[key];
    if (typeof v === 'string' && v) return v;
  }
  return '';
}

function metaNumber(meta: Record<string, unknown>, key: string): number | null {
  const v = meta[key];
  if (typeof v === 'number') return Math.trunc(v);
  if (typeof v === 'string' && /^[+-]?\d+$/.test(v)) return Number(v);
  return null;
}

function isOpenChatMessage(toType: number): boolean {
  return toType === 4 || toType === 7;
}

function displaySender(src: MediaSource, from: string, contentInfo: Record<string, unknown>): string {
  const known = src.contacts.get(from);
  if (known && known !== from) return known;
  return metaString(contentInfo, 'fromName') || from;
}

function sentAtOf(ms: number): string {
  return ms === 0 ? '' : (tsToIso(ms) ?? '');
}

function columns(has: HasColumn, names: readonly string[]): string {
  return names.map((name) => (has(name) ? name : `NULL AS ${name}`)).join(',');
}

function rangeClause(where: string[], params: unknown[], sinceTs: number, untilTs: number): boolean {
  if (sinceTs !== 0) {
    where.push('_createdTime>=?');
    params.push(sinceTs * 1000);
  }
  if (untilTs !== 0) {
    where.push('_createdTime<=?');
    params.push(untilTs * 1000 + 999);
  }
  return sinceTs === 0;
}

export function refuseNothingToDownload(id: string, ct: number, type: number, attribute: number): void {
  let kind = contentTypeName(ct);
  if (attribute === 1) {
    throw invalid(`message ${id} was unsent (type unsent, original_type ${kind}); there is nothing to download`);
  }
  if (type === 3 || ct === 18) kind = 'event';
  else if (ct === 1 || ct === 2 || ct === 3 || ct === 14) return;
  throw invalid(`message ${id} is not a file, image, video or voice message (type ${kind})`);
}

const DOWNLOAD_COLUMNS = ['_id', '_chatId', '_from', '_toType', '_contentType', '_contentInfo', '_contentMetadata', '_createdTime', '_type', '_attribute'];

export function downloadJobs(src: MediaSource, q: DownloadQuery, nowMs: number): DownloadJob[] {
  let where = [`_contentType IN (${q.media ? '1,2,3,14' : '14'})`];
  const params: unknown[] = [];
  let newest = false;
  if (q.id) {
    where = ['_id=?'];
    params.push(q.id);
  } else {
    if (!q.chat) throw invalid('line_download requires a chat or id');
    params.push(src.resolveChatId(q.chat));
    where.push('_chatId=?', plainKindSql(src.hasColumn));
    newest = rangeClause(where, params, q.sinceTs, q.untilTs);
  }
  const rows = src.all(
    `SELECT ${columns(src.hasColumn, DOWNLOAD_COLUMNS)} FROM _message WHERE ${where.join(' AND ')} ORDER BY _createdTime ${newest ? 'DESC' : 'ASC'} LIMIT ?`,
    [...params, saneLimit(q.limit, DEFAULT_DOWNLOAD_LIMIT)],
  );
  const jobs: DownloadJob[] = [];
  for (const row of rows) {
    const ct = int(row._contentType);
    if (q.id) refuseNothingToDownload(q.id, ct, int(row._type), int(row._attribute));
    const from = text(row._from);
    const chatId = text(row._chatId);
    const ci = parseMeta(text(row._contentInfo));
    const meta = parseMeta(text(row._contentMetadata));
    const res: DownloadResult = {
      id: text(row._id),
      chat_id: chatId,
      chat_name: src.chatName(chatId),
      type: CONTENT_TYPE[ct] ?? 'type',
      sender: displaySender(src, from, ci),
      sender_id: from,
      filename: metaString(ci, 'fileName') || metaString(meta, 'FILE_NAME', 'fileName'),
      sent_at: sentAtOf(int(row._createdTime)),
      from_me: from !== '' && src.ownMids.has(from),
      status: 'downloaded',
      saved_as: '',
      bytes: 0,
      note: '',
    };
    const none = { sid: '', oid: '', keyMaterial: '', url: '' };
    const expires = metaNumber(meta, 'FILE_EXPIRE_TIMESTAMP');
    if (expires !== null && nowMs > expires) {
      jobs.push({ res: { ...res, status: 'expired', note: 'LINE deleted the file from its server (expired)' }, fetch: '', ...none });
      continue;
    }
    const sid = metaString(meta, 'SID');
    const oid = metaString(meta, 'OID');
    const keyMaterial = metaString(ci, 'keyMaterial');
    if (!sid || !oid || !keyMaterial) {
      const direct = directMediaUrl(officialAddress(src.chatType(chatId), chatId, from, meta, 'DOWNLOAD_URL'));
      if (direct.url) {
        jobs.push({ res, fetch: 'url', ...none, url: direct.url });
      } else if (direct.why) {
        jobs.push({ res: { ...res, status: 'unsupported', note: direct.why }, fetch: '', ...none });
      } else if (isOpenChatMessage(int(row._toType))) {
        jobs.push({ res, fetch: 'open_chat', ...none });
      } else {
        jobs.push({ res: { ...res, status: 'no_oid', note: 'message has no server object id or key' }, fetch: '', ...none });
      }
      continue;
    }
    jobs.push({ res, fetch: 'object', sid, oid, keyMaterial, url: '' });
  }
  if (q.id && jobs.length === 0) throw invalid(`no message with id: ${q.id}`);
  if (newest) jobs.reverse();
  return jobs;
}

const PREVIEW_COLUMNS = ['_id', '_from', '_toType', '_contentType', '_contentInfo', '_createdTime', '_contentMetadata'];

interface PreviewRow {
  open: boolean;
  ct: number;
  keyMaterial: string;
  thumbPath: string;
  sid: string;
  oid: string;
  address: string;
}

function previewSource(r: PreviewRow, reach: PreviewReach): { fetch: PreviewFetch; status?: PreviewStatus; note?: string } {
  if (reach.address && !r.thumbPath && !r.keyMaterial && r.address && r.ct !== 14) return { fetch: 'address' };
  if (r.open) return { fetch: '', status: 'unsupported', note: OPEN_CHAT_MEDIA_NOTE };
  if (r.ct === 14) return { fetch: '', status: 'server_only', note: "file is not cached locally; only on LINE's server" };
  if (reach.server && !r.thumbPath && r.keyMaterial && r.sid && r.oid) return { fetch: 'server' };
  if (!r.thumbPath || !r.keyMaterial) return { fetch: '', status: 'not_cached', note: 'no cached thumbnail on this PC' };
  return { fetch: 'cache' };
}

export function previewJobs(src: MediaSource, q: PreviewQuery, reach: PreviewReach = {}): PreviewJob[] {
  const chatId = src.resolveChatId(q.chat);
  const where = ['_chatId=?', '_contentType IN (1,2,14)', plainKindSql(src.hasColumn)];
  const params: unknown[] = [chatId];
  const newest = rangeClause(where, params, q.sinceTs, q.untilTs);
  const rows = src.all(
    `SELECT ${columns(src.hasColumn, PREVIEW_COLUMNS)} FROM _message WHERE ${where.join(' AND ')} ORDER BY _createdTime ${newest ? 'DESC' : 'ASC'} LIMIT ?`,
    [...params, saneLimit(q.limit, DEFAULT_PREVIEW_LIMIT)],
  );
  const chatName = src.chatName(chatId);
  const chatType = src.chatType(chatId);
  const jobs = rows.map((row): PreviewJob => {
    const from = text(row._from);
    const ci = parseMeta(text(row._contentInfo));
    const meta = parseMeta(text(row._contentMetadata));
    const r: PreviewRow = {
      open: isOpenChatMessage(int(row._toType)),
      ct: int(row._contentType),
      keyMaterial: metaString(ci, 'keyMaterial'),
      thumbPath: metaString(ci, 'thumbPath'),
      sid: metaString(meta, 'SID'),
      oid: metaString(meta, 'OID'),
      address: officialAddress(chatType, chatId, from, meta, 'PREVIEW_URL'),
    };
    const source = previewSource(r, reach);
    const res: PreviewResult = {
      id: text(row._id),
      chat_id: chatId,
      chat_name: chatName,
      type: CONTENT_TYPE[r.ct] ?? 'type',
      sender: displaySender(src, from, ci),
      sender_id: from,
      sent_at: sentAtOf(int(row._createdTime)),
      from_me: from !== '' && src.ownMids.has(from),
      status: source.status ?? 'saved',
      saved_as: '',
      bytes: 0,
      note: source.note ?? '',
    };
    return { res, fetch: source.fetch, ct: r.ct, keyMaterial: r.keyMaterial, thumbPath: r.thumbPath, sid: r.sid, oid: r.oid, address: r.address };
  });
  if (newest) jobs.reverse();
  return jobs;
}
