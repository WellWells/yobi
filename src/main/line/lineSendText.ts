import { createHash } from 'node:crypto';
import { LineError, type LineErrorCode } from './errors';
import { goQuote, isGoBlank } from './lineGoText';
import type { LineReader } from './reader';
import { newClientMessageID } from './lineClientId';
import { dedupeKey, mentionMeta, mentionTargets, planMentions, type MentionSpan, type MentionTarget } from './lineMention';
import { replyTarget, type ReplyTarget } from './lineSendReply';
import { LINE_CHAT_KEY_MISSING_TEXT, LINE_GROUP_KEY_MISSING_TEXT, LINE_SEALING_OFF_TEXT } from './sendKeyErrors';
import type { NativeKeysRequest, NativeKeysResult, NativeSendKeys } from './nativeContract';

const MAX_TEXT_CHARS = 10_000;

function isHiddenControl(cp: number): boolean {
  if (cp === 0x0a || cp === 0x09) return false;
  return cp < 0x20 || cp === 0x7f || (cp >= 0x80 && cp <= 0x9f);
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export function normalizeSendText(input: string): { text: string; normalized: boolean } {
  if (LONE_SURROGATE.test(input)) {
    throw new LineError('INVALID_ARGUMENT', 'message text is not valid UTF-8; pass UTF-8 text');
  }
  let out = input.startsWith('\ufeff') ? input.slice(1) : input;
  out = out.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n+$/, '');
  const normalized = out !== input.replace(/[\r\n]+$/, '');
  if (out.includes('\u0000')) {
    throw new LineError('INVALID_ARGUMENT', 'message text contains NUL characters (UTF-16 input?); pass UTF-8 text');
  }
  for (const ch of out) {
    const cp = ch.codePointAt(0) ?? 0;
    if (isHiddenControl(cp)) {
      throw new LineError('INVALID_ARGUMENT', `message text contains the control character U+${cp.toString(16).toUpperCase().padStart(4, '0')}, which LINE does not show; remove it (line breaks and tabs are allowed)`);
    }
  }
  if (isGoBlank(out)) throw new LineError('INVALID_ARGUMENT', 'message text is empty');
  const length = [...out].length;
  if (length > MAX_TEXT_CHARS) {
    throw new LineError('INVALID_ARGUMENT', `message text is too long: ${length} characters (limit ${MAX_TEXT_CHARS} Unicode characters); split it into several messages`);
  }
  return { text: out, normalized };
}

export const CONTENT_TEXT = 0;
export const CONTENT_IMAGE = 1;
export const CONTENT_VIDEO = 2;
export const CONTENT_AUDIO = 3;
export const CONTENT_FILE = 14;

export type NativeKeyPicker = (req: NativeKeysRequest) => Promise<NativeKeysResult>;

export interface ReadyKeys {
  version: 0 | 1 | 2;
  keys: NativeSendKeys;
}

export const NO_SEND_KEYS: NativeSendKeys = { myPrivB64: '', myKeyId: 0, recvKeyId: 0 };

export async function readySendKeys(reader: LineReader, chatId: string, pick: NativeKeyPicker | undefined, opt: { plain?: boolean } = {}): Promise<ReadyKeys> {
  if (!pick) throw new LineError('NATIVE_CORE_UNAVAILABLE', 'LINE native send core is not wired in');
  const km = await pick({ chatId, ...reader.sendKeyRows(chatId) });
  if (km.code) throw new LineError(km.code as LineErrorCode, km.reason || km.code);
  if (km.state === 'disabled') {
    if (opt.plain) return { version: 0, keys: km.keys ?? NO_SEND_KEYS };
    throw new LineError('E2EE_DISABLED', LINE_SEALING_OFF_TEXT);
  }
  if (km.state === 'no_key') {
    throw new LineError('E2EE_KEY_MISSING', km.version === 2 ? LINE_GROUP_KEY_MISSING_TEXT : LINE_CHAT_KEY_MISSING_TEXT);
  }
  if (!km.keys) throw new LineError('DB_UNREADABLE', 'no usable E2EE key found');
  return { version: km.version === 2 ? 2 : 1, keys: km.keys };
}

export interface SendPlan {
  to: string;
  to_name: string;
  chat_type: string;
  from: string;
  text: string;
  text_length: number;
  text_sha256: string;
  normalized: boolean;
  reply_to?: ReplyTarget;
  mentions?: MentionSpan[];
  mentions_all?: boolean;
  sender_key_id: number;
  receiver_key_id: number;
  e2ee_version: number;
  chunk_sizes: number[];
  body_bytes: number;
  endpoint: string;
  dry_run: boolean;
  sent: boolean;
  verified: boolean;
  server_message_id?: string;
  sent_at?: string;
}

export interface PreparedSend {
  plan: SendPlan;
  clientId: string;
  createdTime: number;
  chatId: string;
  from: string;
  account: string;
  text: string;
  keys: ReadyKeys;
  openChat?: boolean;
  dedupeKey: string;
  mentionMeta: string;
  replyTo: string;
  contactWarning?: string;
}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf-8').digest('hex');
}

export interface SendTarget {
  chatId: string;
  toName: string;
  chatType: string;
  from: string;
  contactWarning: string;
}

export function resolveSendTarget(reader: LineReader, to: string, cmd = 'send', openChats = false): SendTarget {
  const chat = reader.resolveChatInfo(to, true);
  const chatId = chat.chat_id;
  if (openChats && chat.type === 'open') return { chatId, toName: chat.name || chatId, chatType: chat.type, from: '', contactWarning: '' };
  const group = chatId.startsWith('c');
  if (!chatId.startsWith('u') && !group) {
    throw new LineError(
      'INVALID_ARGUMENT',
      `${cmd} supports one-to-one chats and groups only; ${goQuote(to)} is a ${chat.type} chat (see candidates)`,
      [{ chat_id: chatId, name: chat.name, type: chat.type }],
    );
  }
  const from = reader.myMid();
  let chatType = chat.type as string;
  let contactWarning = '';
  if (chatId === from) chatType = 'self';
  else if (!group) contactWarning = reader.contactWarning(chatId);
  const toName = group ? chat.name || chatId : reader.displayNameOf(chatId);
  return { chatId, toName, chatType, from, contactWarning };
}

export interface PrepareOptions {
  replyTo?: string;
  replyReader?: LineReader;
  mention?: readonly string[];
  mentionAll?: boolean;
  native?: boolean;
}

function planChatMentions(reader: LineReader, chatId: string, text: string, opt: PrepareOptions): MentionSpan[] {
  const people = opt.mention ?? [];
  if (people.length === 0 && !opt.mentionAll) return [];
  if (!chatId.startsWith('c')) throw new LineError('INVALID_ARGUMENT', 'mention and mention_all work in groups only');
  let targets: MentionTarget[] = [];
  if (people.length > 0) {
    const members = reader.joinedMembers(chatId);
    if (!members) throw new LineError('INVALID_ARGUMENT', 'this PC has no member list for the group; open it once in LINE, then retry');
    targets = mentionTargets(chatId, members, people);
  }
  return planMentions(text, targets, opt.mentionAll === true);
}

export async function prepareSend(
  reader: LineReader,
  pick: NativeKeyPicker | undefined,
  to: string,
  text: string,
  normalized: boolean,
  now: number,
  opt: PrepareOptions = {},
): Promise<PreparedSend> {
  const target = resolveSendTarget(reader, to, 'send', true);
  if (target.chatType === 'open') return prepareOpenChatSend(reader, target, text, normalized, now, opt);
  const { chatId, toName, chatType, from, contactWarning } = target;
  const replyTo = opt.replyTo ?? '';
  const reply = replyTo ? replyTarget(opt.replyReader ?? reader, chatId, replyTo) : undefined;
  const spans = planChatMentions(reader, chatId, text, opt);
  const { version, keys } = await readySendKeys(reader, chatId, pick, { plain: true });
  const clientId = newClientMessageID();
  const plan: SendPlan = {
    to: chatId,
    to_name: toName,
    chat_type: chatType,
    from,
    text,
    text_length: [...text].length,
    text_sha256: sha256Hex(text),
    normalized,
    ...(reply ? { reply_to: reply } : {}),
    ...(spans.length > 0 ? { mentions: spans } : {}),
    ...(opt.mentionAll ? { mentions_all: true } : {}),
    sender_key_id: keys.myKeyId,
    receiver_key_id: keys.recvKeyId,
    e2ee_version: version,
    chunk_sizes: [],
    body_bytes: 0,
    endpoint: '',
    dry_run: true,
    sent: false,
    verified: false,
  };
  const prepared: PreparedSend = {
    plan, clientId, createdTime: now, chatId, from, account: from, text, replyTo, keys: { version, keys },
    dedupeKey: dedupeKey(text, spans), mentionMeta: spans.length > 0 ? mentionMeta(spans) : '',
  };
  if (contactWarning) prepared.contactWarning = contactWarning;
  return prepared;
}

export const OPEN_CHAT_OPTIONS_TEXT = 'reply_to, mention and mention_all are not supported in open chats';

function openChatMember(reader: LineReader, chatId: string, native: boolean): string {
  const row = reader.access().get(
    "SELECT coalesce(s._myMemberId,'') AS me FROM _squareChat c JOIN _square s ON s._mid=c._squareMid WHERE c._squareChatMid=?",
    [chatId],
  );
  const me = typeof row?.me === 'string' ? row.me : '';
  if (me) return me;
  const cure = native ? 'run line_sync with full: true (it reads the list of your open chats again)' : 'open the chat in LINE once';
  throw new LineError('DB_UNREADABLE', `your member id in the open chat's community is not stored; ${cure}, then retry`);
}

function prepareOpenChatSend(reader: LineReader, target: SendTarget, text: string, normalized: boolean, now: number, opt: PrepareOptions): PreparedSend {
  if (opt.replyTo || (opt.mention?.length ?? 0) > 0 || opt.mentionAll) throw new LineError('INVALID_ARGUMENT', OPEN_CHAT_OPTIONS_TEXT);
  const account = reader.myMid();
  const from = openChatMember(reader, target.chatId, opt.native === true);
  const plan: SendPlan = {
    to: target.chatId,
    to_name: target.toName,
    chat_type: target.chatType,
    from,
    text,
    text_length: [...text].length,
    text_sha256: sha256Hex(text),
    normalized,
    sender_key_id: 0,
    receiver_key_id: 0,
    e2ee_version: 0,
    chunk_sizes: [],
    body_bytes: 0,
    endpoint: '',
    dry_run: true,
    sent: false,
    verified: false,
  };
  return {
    plan, clientId: newClientMessageID(), createdTime: now, chatId: target.chatId, from, account, text, replyTo: '',
    keys: { version: 0, keys: NO_SEND_KEYS }, openChat: true, dedupeKey: dedupeKey(text, []), mentionMeta: '',
  };
}
