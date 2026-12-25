export type NativeCall = 'login' | 'accounts' | 'sync' | 'follow' | 'history' | 'poll' | 'command';

export interface NativeAccount {
  id: string;
  me: string;
  email?: string;
  name?: string;
  label?: string;
  handle: string;
  signedOut?: boolean;
  canRelogin?: boolean;
  autoRelogin?: boolean;
  login?: 'qr' | 'password';
  ended?: boolean;
  reloginAt?: number;
}

export type NativeLoginState = 'starting' | 'qr' | 'pin' | 'syncing' | 'done' | 'failed' | 'expired' | 'cancelled';

export interface NativeLoginRequest {
  op: 'start' | 'poll' | 'cancel';
  method?: 'qr' | 'password';
  email?: string;
  password?: string;
  session?: string;
  waitMs?: number;
}

export interface NativeLoginReply {
  session?: string;
  state?: NativeLoginState;
  qrUrl?: string;
  pin?: string;
  account?: NativeAccount;
  synced?: NativeSyncResult;
  notes?: string[];
  code?: string;
  reason?: string;
}

export const LOGIN_NOTE_SYNC_UNFINISHED = 'the first sync did not finish';
export const LOGIN_NOTE_STOPPED_BEFORE_SYNC = 'stopped before the first sync';
export const LOGIN_NOTE_PREVIOUS_IN_USE = 'the account in use before, is still in use';

export const LOGOUT_NOTE_THIS_COMPUTER_ONLY = 'signed out on this computer only';
export const LOGOUT_NOTE_SIGNED_IN_AGAIN = 'the account signed in again meanwhile';
export const LOGOUT_NOTE_HISTORY_NOT_DELETED = 'could not delete the local history';

export interface NativeAccountsRequest {
  op: 'list' | 'label' | 'logout' | 'relogin';
  account?: string;
  label?: string;
  history?: 'keep' | 'delete';
  dryRun?: boolean;
  enabled?: boolean;
}

export interface NativeAccountsReply {
  accounts?: NativeAccount[];
  cliCurrent?: string;
  pcAvailable?: boolean;
  pcLabel?: string;
  note?: string;
  notes?: string[];
  code?: string;
  reason?: string;
}

export interface NativeSyncRequest {
  account: string;
  full?: boolean;
  messages?: number;
  openChat?: string;
}

export interface NativeSyncResult {
  chats: number;
  contacts: number;
  messages: number;
  undecrypted: number;
  operations?: number;
}

export interface NativeSyncReply {
  result?: NativeSyncResult;
  notes?: string[];
  code?: string;
  reason?: string;
}

export interface NativeFollowRequest {
  op: 'start' | 'stop' | 'status';
  account?: string;
}

export interface NativeFollowState {
  account: string;
  running: boolean;
  lastOkAt?: number;
  lastError?: string;
  ended?: boolean;
}

export interface NativeFollowReply {
  follows: NativeFollowState[];
  code?: string;
  reason?: string;
}

export interface NativeHistoryRequest {
  op: 'open' | 'close' | 'status';
  account?: string;
  handle?: number;
}

export interface NativeHistoryStatus {
  source?: string;
  me?: string;
  name?: string;
  email?: string;
  login?: string;
  signed_out?: boolean;
  ended?: boolean;
  line_running: boolean;
  db_path: string;
  db_size_bytes: number;
  messages?: number;
  db_modified_at?: string;
  wal_modified_at?: string;
  key_cached: boolean;
  newest_message_at?: string;
  oldest_message_at?: string;
  stale_chats?: unknown;
  note?: string;
}

export interface NativeHistoryReply {
  handle?: number;
  path?: string;
  hexKey?: string;
  me?: string;
  status?: NativeHistoryStatus;
  code?: string;
  reason?: string;
}

export type NativePollOp = 'list' | 'get' | 'add' | 'vote' | 'add_choice' | 'edit' | 'share' | 'close' | 'delete';

export interface NativePollParams {
  id?: string;
  limit?: number;
  ids?: boolean;
  title?: string;
  choices?: string[];
  images?: Record<string, string>;
  date?: boolean;
  multiple?: boolean;
  anonymous?: boolean;
  allowAdd?: boolean;
  deadline?: number;
  noDeadline?: boolean;
  dryRun?: boolean;
}

export interface NativeSourceFields {
  source?: 'native';
  account?: string;
}

export interface NativePollRequest extends NativeSourceFields {
  op: NativePollOp;
  chatId: string;
  chatName: string;
  chatType: string;
  ownMid: string;
  names?: Record<string, string>;
  tokens?: string[];
  clientEnv?: Record<string, string>;
  params: NativePollParams;
}

export interface NativePollReply {
  result?: unknown;
  notes?: string[];
  outcome: 'ok' | 'dryrun' | 'failed' | 'uncertain';
  code?: string;
  reason?: string;
  serverCode?: number;
}

export function isPollWrite(op: NativePollOp): boolean {
  return op !== 'list' && op !== 'get';
}
