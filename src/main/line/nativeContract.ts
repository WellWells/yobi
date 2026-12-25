import type { NativeSourceFields } from './nativeAccountsContract';
import type { MessageRow } from './schema';

export const NATIVE_CORE_UNAVAILABLE = 'NATIVE_CORE_UNAVAILABLE' as const;
export const NATIVE_CORE_UNAVAILABLE_TEXT = 'LINE native send core is unavailable';

export const NATIVE_CORE_VERSION = '1.5.0';

export type NativeClientEnv = Record<string, string>;

export interface NativeKeysRequest {
  chatId: string;
  keychain: string;
  publicKeys: string;
  found: boolean;
  enabled: boolean;
}

export interface NativeKeysResult {
  state: 'ready' | 'no_key' | 'disabled' | 'failed';
  version: number;
  keys?: NativeSendKeys;
  code?: string;
  reason?: string;
}

export interface NativeSquareQuery {
  chatMid: string;
  threadMid?: string;
  syncToken?: string;
  continuation?: string;
  limit: number;
  direction?: number;
}

export interface NativeSquareRequest extends NativeSourceFields {
  query: NativeSquareQuery;
  tokens: string[];
  token?: string;
  clientEnv?: NativeClientEnv;
}

export interface NativeSquareMessage {
  row: MessageRow;
  id: string;
  chatMid: string;
  threadMid: string;
  threadRoot: boolean;
  state: number;
  sender?: string;
  sync?: string;
}

export interface NativeSquareReply {
  messages: NativeSquareMessage[];
  events: number;
  lastEventAt: number;
  syncToken: string;
  continuation: string;
  unsent?: string[];
}

export interface NativeSquareResult {
  outcome: 'ok' | 'refused' | 'failed';
  tokenIndex: number;
  reply?: NativeSquareReply;
  refused?: { app: boolean; code: number; reason: string };
  reason?: string;
  code?: string;
}

export type NativeActionName = 'react' | 'remove_reaction' | 'unsend';

export interface NativeActionRequest extends NativeSourceFields {
  action: NativeActionName;
  chatId: string;
  messageId: string;
  reaction?: number;
  seq: number;
  clientId: string;
  clientEnv?: NativeClientEnv;
  tokens: string[];
}

export interface NativeActionResult {
  outcome: NativeOutcome;
  code?: string;
  reason?: string;
}

export interface NativeSendKeys {
  myPrivB64: string;
  myKeyId: number;
  recvKeyId: number;
  recvPubB64?: string;
  groupPrivB64?: string;
  keychain?: string;
  publicKeys?: string;
}

export interface NativeSendRequest extends NativeSourceFields {
  chatId: string;
  from: string;
  version: 0 | 1 | 2;
  toType: 0 | 2;
  contentType: number;
  text: string;
  keys: NativeSendKeys;
  clientId: string;
  createdTime: number;
  relatedId?: string;
  clientEnv?: NativeClientEnv;
  tokens: string[];
  dryRun: boolean;
  randomSeedB64?: string;
}

export interface NativeSendFileRequest extends NativeSourceFields {
  chatId: string;
  from: string;
  toType: 0 | 2;
  keys: NativeSendKeys;
  clientId: string;
  createdTime: number;
  relatedId?: string;
  clientEnv: NativeClientEnv;
  tokens: string[];
  file: {
    path: string;
    name: string;
    ext: string;
    contentType: number;
    bytes: number;
    previewB64?: string;
    width?: number;
    height?: number;
    durationMs?: number;
    animated?: boolean;
  };
  album?: { gid: string; seq: number; total: number };
  dryRun: boolean;
  randomSeedB64?: string;
}

export interface NativeDownloadRequest extends NativeSourceFields {
  sid: string;
  oid: string;
  messageId: string;
  keyMaterialB64: string;
  tokens: string[];
  clientEnv: NativeClientEnv;
  targetPath: string;
  maxBytes?: number;
  kind?: 'open_chat' | 'url' | 'preview';
  url?: string;
}

export interface NativeDownloadResult {
  status: 'downloaded' | 'http_error' | 'decrypt_failed' | 'auth' | 'blocked' | 'no_body';
  bytes: number;
  acceptedTokenIndex: number;
  code: string;
  reason: string;
}

export type NativeOutcome =
  | 'ok'
  | 'auth'
  | 'not_sent'
  | 'blocked'
  | 'failed'
  | 'server_error'
  | 'uncertain'
  | 'dryrun';

export interface NativeSendResult {
  chunkSizes: number[];
  bodyBytes: number;
  senderKeyId: number;
  receiverKeyId: number;
  e2eeVersion: number;
  endpoint?: string;
  outcome: NativeOutcome;
  serverId?: string;
  createdTimeMs?: number;
  code: string;
  reason: string;
  oid?: string;
  expiresAt?: string;
  verified?: boolean;
  clientId?: string;
  notes?: string[];
}

export interface NativeTokensResult {
  tokens: string[];
  code?: string;
  reason?: string;
}

export interface NativeChannelToken {
  channelId: string;
  accessToken: string;
  expiration: number;
}

export type NativeTimelineReadOp = 'notes' | 'note' | 'albums' | 'album_photos' | 'download_item';
export type NativeTimelineWriteOp =
  | 'note_add'
  | 'note_comment'
  | 'note_edit'
  | 'note_delete'
  | 'comment_delete'
  | 'album_create'
  | 'album_add'
  | 'album_delete'
  | 'photo_delete';
export type NativeTimelineOp = NativeTimelineReadOp | NativeTimelineWriteOp;

const TIMELINE_WRITE_OPS: readonly NativeTimelineWriteOp[] = [
  'note_add', 'note_comment', 'note_edit', 'note_delete', 'comment_delete', 'album_create', 'album_add', 'album_delete', 'photo_delete',
];

export function isTimelineWrite(op: string): op is NativeTimelineWriteOp {
  return (TIMELINE_WRITE_OPS as readonly string[]).includes(op);
}

export interface NativeNoteCursor {
  postId: string;
  updatedTime: string | number;
}

export interface NativeTimelineParams {
  postId?: string;
  commentId?: string;
  albumId?: string;
  photos?: string[];
  comments?: number;
  limit?: number;
  cursor?: NativeNoteCursor | string;
  commentCursor?: string;
  since?: number;
  until?: number;
  text?: string;
  title?: string;
  path?: string;
  name?: string;
  kind?: 'note_media' | 'album_photo';
  oid?: string;
  objectId?: string;
  svc?: string;
  sid?: string;
  targetPath?: string;
  maxBytes?: number;
  ids?: boolean;
  dryRun?: boolean;
  names?: Record<string, string>;
}

export interface NativeTimelineRequest extends NativeSourceFields {
  op: NativeTimelineOp;
  chatId: string;
  chatName: string;
  chatType: string;
  ownMid: string;
  channelTokens: NativeChannelToken[];
  clientEnv?: NativeClientEnv;
  params: NativeTimelineParams;
}

export interface NativeTimelineObject {
  postId?: string;
  id: string;
  oid?: string;
  svc: string;
  sid: string;
}

export interface NativeTimelineDownload {
  status: 'downloaded' | 'http_error' | 'blocked' | 'auth' | 'no_body';
  bytes: number;
  code?: string;
  reason?: string;
}

export interface NativeTimelineReply {
  result?: unknown;
  notes?: string[];
  next?: unknown;
  objects?: NativeTimelineObject[];
  outcome?: 'sent' | 'failed' | 'uncertain';
  code?: string;
  reason?: string;
  serverCode?: number;
}
