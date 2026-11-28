/**
 * A group's notes and albums (the Notes and Albums tabs of a LINE group), through the native core:
 * one op per call, which is one page, one item or one write. This module resolves the group, reads
 * the user's id and every stored channel token on a fresh handle (LINE PC renews the tokens while it
 * runs, which the shared handle does not see), makes the call, and turns the answer into a LineError
 * or hands the core's JSON on unchanged. Paging, budgets, files, the send log and the duplicate
 * guard belong to the callers.
 */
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
import type { LineReader } from './reader';

export interface TimelineCall {
  op: NativeTimelineOp;
  /** The group: a chat_id or its name (exactly, for a write, as a send resolves it). */
  chat: string;
  params?: NativeTimelineParams;
  /** The tool a message names (default: the op). */
  tool?: string;
}

/** The group a call went to. */
export interface TimelineChat {
  chat_id: string;
  name: string;
  type: string;
}

export interface TimelineReply {
  chat: TimelineChat;
  /** The core's result as it gave it: what line-cli prints for that page, item or write. */
  result: unknown;
  /** line-cli's stderr notes for the call, in the tools' wording. */
  notes: string[];
  /** Where the next page starts (absent: no more pages). */
  next?: unknown;
  /** What download_item needs for each photo or video the page listed. */
  objects: NativeTimelineObject[];
}

/** The shared reader, for resolving the group and the names the user knows people by. */
export type TimelineReader = Pick<LineReader, 'resolveChatInfo' | 'access'>;
/** A fresh reader, for the user's id and the channel tokens. */
export type TimelineFreshReader = Pick<LineReader, 'myMid' | 'channelTokenRows'>;

export interface TimelineDeps {
  nativeTimeline(req: NativeTimelineRequest): Promise<NativeTimelineReply>;
  clientEnv(): NativeClientEnv;
  /** A new read-only handle on LINE's database; the caller closes it. */
  fresh(): Promise<{ reader: TimelineFreshReader; close: () => void }>;
}

// The ops whose output or messages name people: they get the names the user knows them by.
const NAMED_OPS: ReadonlySet<NativeTimelineOp> = new Set<NativeTimelineOp>(['notes', 'note', 'album_photos', 'note_delete', 'comment_delete']);

/**
 * The group of a notes or albums call, as line-cli resolves it: like a read, or exactly for a
 * write; anything but a group is INVALID_ARGUMENT with the chat as the candidate.
 */
export function timelineChat(reader: TimelineReader, arg: string, write: boolean, tool: string): TimelineChat {
  if (arg.trim() === '') throw new LineError('INVALID_ARGUMENT', `${tool} needs a group: a chat_id or the group's name`);
  const c = reader.resolveChatInfo(arg, write);
  const chat: TimelineChat = { chat_id: c.chat_id, name: c.name, type: c.type };
  if (c.chat_id.startsWith('c')) return chat;
  let why = 'only groups have notes and albums';
  if (c.chat_id.startsWith('u')) why = 'this connector reads notes and albums of groups only (LINE keeps one-to-one notes under another account mapping)';
  else if (c.chat_id.startsWith('m') || c.chat_id.startsWith('t')) why = 'open chats keep their notes and albums in another service, which this connector does not read';
  throw new LineError('INVALID_ARGUMENT', `${tool} works in groups only; ${goQuote(c.name || c.chat_id)} is a ${c.type || 'non-group'} chat: ${why}`, [chat]);
}

// The user's id and every channel token row, read on a new handle.
async function freshCredentials(deps: TimelineDeps): Promise<{ ownMid: string; channelTokens: NativeChannelToken[] }> {
  const { reader, close } = await deps.fresh();
  try {
    return { ownMid: reader.myMid(), channelTokens: reader.channelTokenRows() };
  } finally {
    close();
  }
}

// The read that shows whether a write of op happened.
function checkCall(op: NativeTimelineOp, chatId: string): string {
  return `${op.startsWith('note') || op.startsWith('comment') ? TOOL_WORDS.notes : TOOL_WORDS.albums} with chat ${chatId}`;
}

/**
 * The error an answer of the core stands for, null when it succeeded. `sends` is a write that is
 * not a dry run: only an outcome of `failed` says nothing happened, so anything else that is not
 * `sent` is SEND_UNCERTAIN. A code outside LineErrorCode (a read LINE's server refused) is a plain
 * error, which the tools report as ERROR.
 */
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

/** One op on a group's notes or albums. */
export async function runTimeline(reader: TimelineReader, call: TimelineCall, deps: TimelineDeps): Promise<TimelineReply> {
  const { op } = call;
  const tool = call.tool ?? op;
  const params = call.params ?? {};
  const write = isTimelineWrite(op);
  const sends = write && params.dryRun !== true;
  const chat = timelineChat(reader, call.chat, write, tool);
  const { ownMid, channelTokens } = await freshCredentials(deps);
  const names = params.names ?? (NAMED_OPS.has(op) ? Object.fromEntries(reader.access().contacts()) : undefined);
  const req: NativeTimelineRequest = {
    op, chatId: chat.chat_id, chatName: chat.name, chatType: chat.type, ownMid, channelTokens,
    clientEnv: deps.clientEnv(), params: names ? { ...params, names } : params,
  };
  let reply: NativeTimelineReply;
  try {
    reply = await deps.nativeTimeline(req);
  } catch (err) {
    // A missing core or platform means nothing was sent; once a write was handed over, anything else may have been.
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
