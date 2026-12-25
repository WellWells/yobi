import type { NativeSourceFields } from './nativeAccountsContract';
import type { NativeSquareMessage } from './nativeContract';

export type NativeCommandRead = 'announcements' | 'stickers' | 'note_search' | 'members' | 'reactors' | 'sender_names' | 'save_replies';

export type NativeCommandWrite =
  | 'send' | 'send_files' | 'sticker' | 'forward' | 'react' | 'unsend' | 'mark_read'
  | 'announcement_add' | 'announcement_remove'
  | 'group_create' | 'group_rename' | 'group_invite' | 'group_cancel_invite'
  | 'friend' | 'note_share';

export interface NativeCommandParams {
  to?: string;
  from?: string;
  id?: string;
  text?: string;
  query?: string;
  name?: string;
  members?: string[];
  mentions?: string[];
  mentionAll?: boolean;
  replyTo?: string;
  files?: string[];
  asFile?: boolean;
  asVoice?: boolean;
  sticker?: string;
  reaction?: string;
  remove?: boolean;
  change?: 'nickname' | 'favorite' | 'hidden';
  value?: string;
  limit?: number;
  comments?: number;
  ids?: boolean;
  offline?: boolean;
  dryRun?: boolean;
  allowDuplicate?: boolean;
}

export interface NativeCommandSource extends NativeSourceFields {
  dbPath?: string;
  dbKey?: string;
}

export interface NativeCommandRequest extends NativeCommandSource {
  op: NativeCommandRead | NativeCommandWrite;
  tokens?: string[];
  params: NativeCommandParams;
  replies?: NativeSquareMessage[];
  removed?: Record<string, string>;
}

export interface NativeCommandReply {
  result?: unknown;
  notes?: string[];
  outcome: 'ok' | 'dryrun' | 'failed' | 'uncertain';
  code?: string;
  reason?: string;
  candidates?: { chat_id: string; name: string; type: string }[];
  people?: Record<string, unknown>[];
}

const READS: ReadonlySet<string> = new Set<NativeCommandRead>(['announcements', 'stickers', 'note_search', 'members', 'reactors', 'sender_names', 'save_replies']);

export function isCommandWrite(op: NativeCommandRequest['op']): op is NativeCommandWrite {
  return !READS.has(op);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function commandTarget(plan: Readonly<Record<string, unknown>>): string {
  const chat = text(plan.to) || text(plan.chat_id);
  if (chat) return chat;
  const members = Array.isArray(plan.members) ? plan.members.map((one) => text((one as Record<string, unknown> | null)?.id)) : [];
  return members.length > 0 ? members.join(' ') : text(plan.id);
}
