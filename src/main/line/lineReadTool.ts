import { LineError } from './errors';
import type { LineReader } from './reader';
import { saneLimit, type ParsedMessage } from './schema';
import { chatFreshness, historyHint, historyNote, isThreadChat, MAX_READ_THREADS, onlineNotes, staleFor, staleNote, threadsNotReadNote } from './lineFreshness';
import { limitNote, pageNote, resolvedNote, TOOL_WORDS } from './lineNotes';
import { effectiveReadLimit } from './lineReadRange';
import { readChat, readContext } from './lineOnline';
import type { SquareMessage } from './lineSquare';
import { OnlineServer, type SquareCaller } from './lineSquareServer';
import { DEFAULT_UNREAD_CHATS, DEFAULT_UNREAD_PER_CHAT, readUnread, type LineUnreadChat } from './lineUnread';

export interface OnlineDeps {
  connect?: () => Promise<SquareCaller>;
  names?: (chatId: string, ids: string[]) => Promise<Record<string, unknown>>;
  saveReplies?: (replies: SquareMessage[], removed: Record<string, string>) => void;
  signal?: AbortSignal;
  now?: () => number;
  notify?: (line: string) => void;
}

export interface ToolOutput<T> {
  value: T;
  notes: string[];
}

export function checkMaxThreads(value: unknown): number {
  if (value === undefined || value === null) return 0;
  const n = typeof value === 'number' ? value : Number.NaN;
  if (!Number.isInteger(n) || n < 0 || n > MAX_READ_THREADS) {
    throw new LineError('INVALID_ARGUMENT', `${TOOL_WORDS.maxThreads} must be between 1 and ${MAX_READ_THREADS}`);
  }
  return n;
}

export interface HistoryArgs {
  chat: string;
  sinceSec: number;
  untilSec: number;
  limit?: number;
  offline: boolean;
  maxThreads: number;
  savedHistory?: boolean;
  namedBoundary?: boolean;
}

function push(notes: string[], note: string): void {
  if (note) notes.push(note);
}

const MAX_NAMES = 100;

const isCommunity = (type: string): boolean => type === 'open' || type === 'thread';

async function nameSenders(chatId: string, messages: ParsedMessage[], known: ReadonlyMap<string, string>, deps: OnlineDeps): Promise<void> {
  const nameless = messages.filter((m) => m.sender_id?.startsWith('p') && m.sender === m.sender_id && !known.has(m.sender_id));
  const ids = [...new Set(nameless.map((m) => m.sender_id ?? ''))].slice(0, MAX_NAMES);
  if (ids.length === 0 || !deps.names) return;
  const names = await deps.names(chatId, ids).catch(() => ({}) as Record<string, unknown>);
  for (const m of nameless) {
    const name = names[m.sender_id ?? ''];
    if (typeof name === 'string' && name) m.sender = name;
  }
}

export async function readHistory(reader: LineReader, args: HistoryArgs, deps: OnlineDeps = {}): Promise<ToolOutput<ParsedMessage[]>> {
  const { sinceSec: st, untilSec: ut } = args;
  if (st !== 0 && ut !== 0 && st > ut) throw new LineError('INVALID_ARGUMENT', `${TOOL_WORDS.since} is later than ${TOOL_WORDS.until}`);
  const resolved = reader.resolveChatInfo(args.chat, false);
  const acc = reader.access();
  const server = new OnlineServer({ ...deps, enabled: !args.offline, maxThreads: args.maxThreads, savedHistory: args.savedHistory });
  const opt = { sinceSec: st, untilSec: ut, limit: args.limit };
  const res = await readChat(readContext(acc), resolved, opt, server);
  if (!args.offline && isCommunity(resolved.type)) {
    if (!server.isDown()) await nameSenders(resolved.chat_id, res.messages, acc.contacts(), deps);
    if (server.replies.length + server.removed.size > 0) deps.saveReplies?.(server.replies, Object.fromEntries(server.removed));
  }
  const fr = chatFreshness(acc.all, resolved.chat_id);
  const notes: string[] = [];
  push(notes, resolvedNote(args.chat, resolved));
  notes.push(...onlineNotes(server.finalReport()));
  const hint = historyHint('none', { saved: args.savedHistory, offline: args.offline });
  push(notes, threadsNotReadNote(resolved.chat_id, res.threadsNotRead ?? 0, res.repliesNotRead ?? 0, hint));
  const thread = isThreadChat(resolved.chat_id);
  const ids = res.counted.map((m) => m.id);
  if (!res.complete && fr && staleFor(fr, ut)) {
    notes.push(staleNote(resolved.chat_id, fr, hint));
    if (!thread) push(notes, historyNote(resolved.chat_id, fr, ids, st, ut, hint));
  } else if (!res.complete || !thread) {
    push(notes, historyNote(resolved.chat_id, fr, ids, st, ut, hint));
  }
  const next = st !== 0 ? `newer: rerun with ${TOOL_WORDS.since} <last sent_at>` : `older: rerun with ${TOOL_WORDS.until} <first sent_at>`;
  const first = res.counted[0]?.sent_at ?? '';
  const last = res.counted[res.counted.length - 1]?.sent_at ?? '';
  push(notes, pageNote(res.counted.length, effectiveReadLimit(opt), first, last, next, args.namedBoundary === true));
  return { value: res.messages, notes };
}

export interface UnreadArgs {
  limitChats?: number;
  perChatLimit?: number;
  includeOfficial: boolean;
  includeHidden: boolean;
  offline: boolean;
  lineStopped?: boolean;
  savedHistory?: boolean;
}

export async function readUnreadChats(reader: LineReader, args: UnreadArgs, deps: OnlineDeps = {}): Promise<ToolOutput<LineUnreadChat[]>> {
  const server = new OnlineServer({ ...deps, enabled: !args.offline, savedHistory: args.savedHistory });
  const entries = await readUnread(
    reader.access(),
    { limitChats: args.limitChats, perChatLimit: args.perChatLimit, includeOfficial: args.includeOfficial, includeHidden: args.includeHidden, lineStopped: args.lineStopped === true || args.savedHistory === true },
    server,
  );
  const notes = onlineNotes(server.finalReport());
  const hint = historyHint('none', { saved: args.savedHistory, offline: args.offline });
  push(notes, limitNote(entries.length, saneLimit(args.limitChats, DEFAULT_UNREAD_CHATS), `raise ${TOOL_WORDS.limitChats}`));
  let cut = 0;
  for (const e of entries) {
    if (e.more) cut++;
    if (e.chat.stale && e.freshness) notes.push(staleNote(e.chat.chat_id, e.freshness, hint));
  }
  if (cut > 0) {
    const perChat = saneLimit(args.perChatLimit, DEFAULT_UNREAD_PER_CHAT);
    notes.push(
      `note: ${cut} chat(s) have more unread messages than ${TOOL_WORDS.perChatLimit} ${perChat}; raise it or page older with ${TOOL_WORDS.read} with chat_id <chat_id> and ${TOOL_WORDS.until} <first sent_at>`,
    );
  }
  return { value: entries.map((e) => e.chat), notes };
}
