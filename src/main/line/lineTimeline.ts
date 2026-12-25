import type { ChangeGate } from './approvedSend';
import { isLineError, isLineErrorCode, LineError } from './errors';
import { goQuote } from './lineGoText';
import { TOOL_WORDS } from './lineNotes';
import { adaptTimelineMessage } from './nativeMessageAdapt';
import {
  isTimelineWrite,
  type NativeChannelToken,
  type NativeClientEnv,
  type NativeTimelineObject,
  type NativeTimelineOp,
  type NativeTimelineParams,
  type NativeTimelineReply,
  type NativeTimelineRequest,
} from './nativeContract';
import type { NativeSourceFields } from './nativeAccountsContract';
import type { LineReader } from './reader';

export interface TimelineCall {
  op: NativeTimelineOp;
  chat: string;
  params?: NativeTimelineParams;
  tool?: string;
}

export interface TimelineChat {
  chat_id: string;
  name: string;
  type: string;
}

export interface TimelineReply {
  chat: TimelineChat;
  result: unknown;
  notes: string[];
  next?: unknown;
  objects: NativeTimelineObject[];
}

export type TimelineReader = Pick<LineReader, 'resolveChatInfo' | 'access'>;
export type TimelineFreshReader = Pick<LineReader, 'myMid' | 'channelTokenRows'>;

export interface TimelineDeps {
  nativeTimeline(req: NativeTimelineRequest): Promise<NativeTimelineReply>;
  clientEnv(): NativeClientEnv;
  coreSource?(): NativeSourceFields;
  fresh(): Promise<{ reader: TimelineFreshReader; close: () => void }>;
  mayGo?: ChangeGate;
}

const NAMED_OPS: ReadonlySet<NativeTimelineOp> = new Set<NativeTimelineOp>(['notes', 'note', 'album_photos', 'note_edit', 'note_delete', 'comment_delete']);

export function timelineChat(reader: TimelineReader, arg: string, write: boolean, tool: string): TimelineChat {
  if (arg.trim() === '') throw new LineError('INVALID_ARGUMENT', `${tool} needs a chat: a chat_id or its name`);
  const c = reader.resolveChatInfo(arg, write);
  const chat: TimelineChat = { chat_id: c.chat_id, name: c.name, type: c.type };
  const notes = tool.includes('note');
  if (c.chat_id.startsWith('c') || (notes && c.chat_id.startsWith('u') && c.type === 'personal')) return chat;
  const scope = notes ? 'groups and one-to-one chats with friends' : 'groups';
  const community = c.chat_id.startsWith('m') || c.chat_id.startsWith('t');
  const why = community ? ': open chats keep their notes and albums in another service, which this connector does not read' : '';
  throw new LineError('INVALID_ARGUMENT', `${tool} works in ${scope} only; ${goQuote(c.name || c.chat_id)} is a ${c.type || 'non-group'} chat${why}`, [chat]);
}

async function freshCredentials(deps: TimelineDeps): Promise<{ ownMid: string; channelTokens: NativeChannelToken[] }> {
  const { reader, close } = await deps.fresh();
  try {
    return { ownMid: reader.myMid(), channelTokens: reader.channelTokenRows() };
  } finally {
    close();
  }
}

function checkCall(op: NativeTimelineOp, chatId: string): string {
  return `${op.startsWith('note') || op.startsWith('comment') ? TOOL_WORDS.notes : TOOL_WORDS.albums} with chat ${chatId}`;
}

export function timelineReplyError(reply: NativeTimelineReply, op: NativeTimelineOp, sends: boolean, chatId: string): Error | null {
  if (!reply.code) {
    if (!sends || reply.outcome === 'sent') return null;
    return new LineError('SEND_UNCERTAIN', `LINE's answer did not say whether it was done; check with ${checkCall(op, chatId)} before trying again`);
  }
  const message = adaptTimelineMessage(reply.reason || reply.code);
  if (sends && reply.outcome !== 'failed') return new LineError('SEND_UNCERTAIN', message);
  if (isLineErrorCode(reply.code)) return new LineError(reply.code, message);
  return sends ? new LineError('SEND_FAILED', message) : new Error(message);
}

export async function runTimeline(reader: TimelineReader, call: TimelineCall, deps: TimelineDeps): Promise<TimelineReply> {
  const { op } = call;
  const tool = call.tool ?? op;
  const params = call.params ?? {};
  const write = isTimelineWrite(op);
  const sends = write && params.dryRun !== true;
  const chat = timelineChat(reader, call.chat, write, tool);
  const source = deps.coreSource?.() ?? {};
  const { ownMid, channelTokens } = source.source === 'native' ? { ownMid: '', channelTokens: [] } : await freshCredentials(deps);
  const names = params.names ?? (NAMED_OPS.has(op) ? Object.fromEntries(reader.access().contacts()) : undefined);
  const req: NativeTimelineRequest = {
    op, chatId: chat.chat_id, chatName: chat.name, chatType: chat.type, ownMid, channelTokens,
    clientEnv: deps.clientEnv(), params: names ? { ...params, names } : params, ...source,
  };
  if (sends) deps.mayGo?.(source.account ?? ownMid, chat.chat_id);
  let reply: NativeTimelineReply;
  try {
    reply = await deps.nativeTimeline(req);
  } catch (err) {
    const kept = isLineError(err) && (err.code === 'NATIVE_CORE_UNAVAILABLE' || err.code === 'UNSUPPORTED_PLATFORM' || err.code === 'SEND_UNCERTAIN');
    if (!sends || kept) throw err;
    throw new LineError('SEND_UNCERTAIN', `the outcome is unknown (${err instanceof Error ? err.message : String(err)}); check with ${checkCall(op, chat.chat_id)} before trying again`);
  }
  const failure = timelineReplyError(reply, op, sends, chat.chat_id);
  if (failure) throw failure;
  return {
    chat,
    result: reply.result,
    notes: (reply.notes ?? []).map(adaptTimelineMessage),
    ...(reply.next !== undefined ? { next: reply.next } : {}),
    objects: reply.objects ?? [],
  };
}
