import type { ChatSummary, ReaderAccess } from './reader';
import { MAX_LIMIT, saneLimit, type MessageRow, type ParsedMessage } from './schema';
import { markThreadRoot, type ThreadRoot } from './lineThreadMark';
import { freshness, isBehind, STALE_SLACK_MS, timeIso, type Freshness } from './lineFreshness';
import { effectiveReadLimit, inSpan, limitTimed, pageSpan, rangeMs, readRange, sortTimed, type RangeOptions, type Timed } from './lineReadRange';
import { SquareError, SQUARE_PAGE_SIZE, type SquareMessage } from './lineSquare';
import type { OnlineServer, ThreadMeta } from './lineSquareServer';

export const DEFAULT_READ_THREADS = 20;
export const MAX_GAP_PAGES = 50;
const LAST_EVENT_SLACK_MS = 1000;

export interface ReadResult {
  messages: ParsedMessage[];
  counted: ParsedMessage[];
  complete: boolean;
  threadsNotRead?: number;
  repliesNotRead?: number;
}

export interface ReadContext {
  acc: ReaderAccess;
  parse: (row: Record<string, unknown>) => ParsedMessage;
  message: (row: MessageRow) => ParsedMessage;
  roots: Map<string, ThreadRoot>;
}

export function readContext(acc: ReaderAccess): ReadContext {
  return { acc, parse: acc.parser(), message: acc.message, roots: acc.threadRoots() };
}

function online(server: OnlineServer | null): server is OnlineServer {
  return server?.opt.enabled === true;
}

function createdOf(m: SquareMessage): number {
  return m.row._createdTime ?? 0;
}

export function squareToMessage(ctx: ReadContext, m: SquareMessage, thread: string): ParsedMessage {
  const msg = ctx.message(m.row);
  msg.id = m.id;
  if (m.sender && msg.sender === m.row._from) msg.sender = m.sender;
  if (thread) msg.thread_id = thread;
  else markThreadRoot(msg, ctx.roots);
  return msg;
}

export function plainSquare(m: SquareMessage): boolean {
  return m.row._attribute !== 1;
}

export async function readChat(ctx: ReadContext, chat: ChatSummary, opt: RangeOptions, server: OnlineServer | null): Promise<ReadResult> {
  if (chat.type === 'thread') return readThreadChat(ctx, chat, opt, server);
  if (chat.type === 'open' && online(server)) return readOpenChat(ctx, chat, opt, server);
  return readStored(ctx, chat, opt);
}

function readStored(ctx: ReadContext, chat: ChatSummary, opt: RangeOptions): ReadResult {
  const timed = readRange(ctx.acc, chat.chat_id, opt);
  const messages = timed.map((t) => t.msg);
  const res: ReadResult = { messages, counted: messages, complete: false };
  if (chat.type !== 'open') return res;
  let { lo, hi } = rangeMs(opt.sinceSec, opt.untilSec);
  if (timed.length > 0 && timed.length === effectiveReadLimit(opt)) {
    ({ lo, hi } = pageSpan(lo, hi, timed[0].created, timed[timed.length - 1].created, opt.sinceSec !== 0));
  }
  const threads = threadsInSpan(ctx, chat.chat_id, lo, hi);
  const replies = storedReplies(ctx, chat.chat_id, lo, hi);
  const stored = new Map<string, number>();
  for (const { msg } of replies) stored.set(msg.thread_id ?? '', (stored.get(msg.thread_id ?? '') ?? 0) + 1);
  if (replies.length > 0) {
    const all = [...timed, ...replies];
    all.sort((a, b) => a.created - b.created);
    res.messages = all.map((t) => t.msg);
  }
  const missing = threads.map((t) => t.replies - (stored.get(t.id) ?? 0)).filter((n) => n > 0);
  res.threadsNotRead = missing.length;
  res.repliesNotRead = missing.reduce((sum, n) => sum + n, 0);
  return res;
}

function storedReplies(ctx: ReadContext, chatId: string, lo: number, hi: number): Timed[] {
  return ctx.acc
    .all(
      'SELECT * FROM _message WHERE _chatId IN (SELECT _threadMid FROM _squareThread WHERE _chatMid=?) AND _createdTime>=? AND (?=0 OR _createdTime<=?) ORDER BY _createdTime',
      [chatId, lo, hi, hi],
    )
    .map((row) => ({ msg: ctx.parse(row), created: Number(row._createdTime) || 0, main: false }));
}

function markRemoved(ctx: ReadContext, all: Timed[], server: OnlineServer | null): void {
  if (!server || server.removed.size === 0) return;
  for (const [i, t] of all.entries()) {
    const thread = server.removed.get(t.msg.id ?? '');
    if (!thread || t.msg.thread_id !== thread) continue;
    const row: MessageRow = { _attribute: 1, _from: t.msg.sender_id ?? '', _createdTime: t.created };
    all[i] = { ...t, msg: squareToMessage(ctx, { row, id: t.msg.id ?? '', chatMid: '', threadMid: thread, threadRoot: false, state: 0 }, thread) };
  }
}

function threadMetaOf(row: Record<string, unknown>, id: string, chat: string): ThreadMeta {
  return {
    id,
    chat,
    rootId: String(row.root ?? ''),
    lastAt: Number(row.lastAt) || 0,
    replies: Number(row.replies) || 0,
    rootAt: Number(row.rootAt) || 0,
  };
}

const THREAD_COLUMNS = 't._messageId AS root, coalesce(t._lastMessageAt,0) AS lastAt, coalesce(t._totalMessageCount,0) AS replies, coalesce(m._createdTime,0) AS rootAt';

function threadMeta(ctx: ReadContext, threadId: string): ThreadMeta {
  const rows = ctx.acc.all(`SELECT t._chatMid AS chat, ${THREAD_COLUMNS} FROM _squareThread t LEFT JOIN _message m ON m._id=t._messageId WHERE t._threadMid=?`, [threadId]);
  const row = rows.at(-1);
  return row ? threadMetaOf(row, threadId, String(row.chat ?? '')) : threadMetaOf({}, threadId, '');
}

function threadsInSpan(ctx: ReadContext, chatId: string, lo: number, hi: number): ThreadMeta[] {
  return ctx.acc
    .all(
      `SELECT t._threadMid AS id, ${THREAD_COLUMNS} FROM _squareThread t LEFT JOIN _message m ON m._id=t._messageId
 WHERE t._chatMid=? AND (t._lastMessageAt IS NULL OR t._lastMessageAt>=?) AND (?=0 OR m._createdTime IS NULL OR m._createdTime<=?)
 ORDER BY t._lastMessageAt DESC, t._threadMid`,
      [chatId, lo, hi, hi],
    )
    .map((row) => threadMetaOf(row, String(row.id ?? ''), chatId));
}

function messageById(ctx: ReadContext, id: string): Timed | null {
  const row = ctx.acc.all('SELECT * FROM _message WHERE _id=?', [id])[0];
  return row ? { msg: ctx.parse(row), created: Number(row._createdTime) || 0, main: false } : null;
}

async function readThreadChat(ctx: ReadContext, chat: ChatSummary, opt: RangeOptions, server: OnlineServer | null): Promise<ReadResult> {
  const t = threadMeta(ctx, chat.chat_id);
  if (!t.chat) t.chat = chat.parent_chat_id ?? '';
  const all: Timed[] = [];
  const seen = new Map<string, number>();
  const add = (msg: ParsedMessage, created: number): void => {
    const id = msg.id ?? '';
    if (seen.has(id)) return;
    seen.set(id, all.length);
    all.push({ msg, created, main: false });
  };
  const fresher = (msg: ParsedMessage, created: number): void => {
    const at = seen.get(msg.id ?? '');
    if (at === undefined) add(msg, created);
    else if (msg.id !== t.rootId && all[at].msg.type !== 'unsent') all[at] = { msg, created, main: false };
  };
  if (t.rootId) {
    const root = messageById(ctx, t.rootId);
    if (root) add(root.msg, root.created);
  }
  for (const local of readRange(ctx.acc, chat.chat_id, { sinceSec: opt.sinceSec, untilSec: opt.untilSec, limit: MAX_LIMIT })) {
    local.msg.thread_id = chat.chat_id;
    add(local.msg, local.created);
  }
  let complete = false;
  if (online(server)) {
    if (!t.chat) {
      server.report.failed.push(`${chat.chat_id}: its open chat is not on this PC`);
    } else {
      server.notify(`reading thread ${chat.chat_id} from LINE's server`);
      const { replies, err } = await server.thread(t, rangeMs(opt.sinceSec, opt.untilSec).lo);
      if (err instanceof SquareError) {
        server.failed(chat.chat_id, err);
      } else if (!err) {
        server.report.threads++;
        complete = true;
      }
      for (const m of replies) fresher(squareToMessage(ctx, m, t.id), createdOf(m));
    }
  }
  const { lo, hi } = rangeMs(opt.sinceSec, opt.untilSec);
  markRemoved(ctx, all, server);
  const span = inSpan(all, lo, hi);
  sortTimed(span);
  const messages = limitTimed(span, effectiveReadLimit(opt), opt.sinceSec !== 0).map((x) => x.msg);
  return { messages, counted: messages, complete };
}

async function readOpenChat(ctx: ReadContext, chat: ChatSummary, opt: RangeOptions, server: OnlineServer): Promise<ReadResult> {
  let complete = true;
  let all = readRange(ctx.acc, chat.chat_id, opt).map((t) => ({ ...t, main: true }));
  const mainCount = all.length;
  const f = freshness(ctx.acc.all, chat.chat_id);
  let { lo, hi } = rangeMs(opt.sinceSec, opt.untilSec);
  const limit = effectiveReadLimit(opt);
  const fromSince = opt.sinceSec !== 0;
  const fresh = new Map<string, string>();
  if (!server.opt.savedHistory && f && isBehind(f) && (hi === 0 || hi > f.newestStored) && lo <= f.lastActivity && !(fromSince && mainCount === limit)) {
    const gap = await readGap(ctx, server, chat.chat_id, f, lo, hi);
    complete = gap.complete;
    for (const m of gap.messages) {
      const msg = squareToMessage(ctx, m, '');
      if (!msg.thread_id && m.threadRoot && m.threadMid) fresh.set(msg.id ?? '', m.threadMid);
      all.push({ msg, created: createdOf(m), main: true });
    }
  }
  sortTimed(all);
  all = limitTimed(all, limit, fromSince);
  const counted = all.map((t) => t.msg);
  if (all.length > 0 && all.length === limit) {
    ({ lo, hi } = pageSpan(lo, hi, all[0].created, all[all.length - 1].created, fromSince));
  }
  let threads = threadsInSpan(ctx, chat.chat_id, lo, hi);
  const known = new Set(threads.map((t) => t.id));
  const rootAt = new Map<string, number>();
  const newer: ThreadMeta[] = [];
  for (let i = all.length - 1; i >= 0; i--) {
    const th = fresh.get(all[i].msg.id ?? '');
    if (th && !known.has(th)) {
      known.add(th);
      rootAt.set(th, i);
      newer.push({ id: th, chat: chat.chat_id, rootId: all[i].msg.id ?? '', lastAt: 0, replies: 0, rootAt: all[i].created });
    }
  }
  threads = [...newer, ...threads];
  const n = saneLimit(server.opt.maxThreads, DEFAULT_READ_THREADS);
  if (threads.length > n) {
    server.report.threadsLeft += threads.length - n;
    threads = threads.slice(0, n);
  }
  const seen = new Set(all.map((t) => t.msg.id ?? ''));
  const storedAt = new Map<string, number>();
  for (const reply of storedReplies(ctx, chat.chat_id, lo, hi)) {
    const id = reply.msg.id ?? '';
    if (seen.has(id)) continue;
    seen.add(id);
    storedAt.set(id, all.length);
    all.push(reply);
  }
  for (const [i, t] of threads.entries()) {
    if (!server.isDown()) server.notify(`reading thread ${i + 1}/${threads.length} (${t.id}) from LINE's server`);
    const idx = rootAt.get(t.id);
    const { replies, err } = await server.thread(t, idx !== undefined ? 0 : lo);
    if (err instanceof SquareError) {
      server.failed(t.id, err);
      continue;
    }
    if (err) {
      complete = false;
    } else {
      server.report.threads++;
      if (idx !== undefined) {
        all[idx].msg.thread_id = t.id;
        if (replies.length > 0) all[idx].msg.thread_replies = replies.length;
      }
    }
    for (const m of replies) {
      const at = storedAt.get(m.id);
      if (at !== undefined && all[at].msg.type !== 'unsent') {
        all[at] = { msg: squareToMessage(ctx, m, t.id), created: createdOf(m), main: false };
      } else if (!seen.has(m.id)) {
        seen.add(m.id);
        all.push({ msg: squareToMessage(ctx, m, t.id), created: createdOf(m), main: false });
      }
    }
  }
  markRemoved(ctx, all, server);
  all = inSpan(all, lo, hi);
  sortTimed(all);
  return { messages: all.map((t) => t.msg), counted, complete };
}

function syncToken(ctx: ReadContext, chatId: string): string {
  try {
    return String(ctx.acc.all("SELECT coalesce(_token,'') AS token FROM _squareToken WHERE _id=?", [chatId]).at(-1)?.token ?? '');
  } catch {
    return '';
  }
}

export async function readGap(
  ctx: ReadContext,
  server: OnlineServer,
  chatId: string,
  f: Freshness,
  loMs: number,
  hiMs: number,
): Promise<{ messages: SquareMessage[]; complete: boolean }> {
  let sync = syncToken(ctx, chatId);
  if (!sync) {
    server.report.cut.push(`${chatId}: LINE for PC has not recorded where its sync of this chat stopped`);
    return { messages: [], complete: false };
  }
  const stored = new Set(
    ctx.acc.all('SELECT _id FROM _message WHERE _chatId=? AND _createdTime>=?', [chatId, f.newestStored - STALE_SLACK_MS]).map((row) => String(row._id)),
  );
  if (!server.isDown()) server.notify(`reading chat ${chatId}'s messages after ${timeIso(f.newestStored)} from LINE's server (this PC does not store them)`);
  const out: SquareMessage[] = [];
  const seen = new Set<string>();
  let reached = 0;
  let near = false;
  for (let page = 0; ; page++) {
    if (page === MAX_GAP_PAGES) {
      server.report.cut.push(`${chatId}: stopped after ${MAX_GAP_PAGES} calls at ${timeIso(reached)}`);
      return { messages: out, complete: false };
    }
    if (page > 0 && page % 10 === 0 && !server.isDown()) server.notify(`reading chat ${chatId} from LINE's server: at ${timeIso(reached)}`);
    let rep;
    try {
      rep = await server.call({ chatMid: chatId, syncToken: sync, limit: SQUARE_PAGE_SIZE });
    } catch (err) {
      if (err instanceof SquareError) server.failed(chatId, err);
      return { messages: out, complete: false };
    }
    for (const m of rep.messages) {
      const created = createdOf(m);
      reached = Math.max(reached, created);
      if (seen.has(m.id) || stored.has(m.id) || (m.threadMid !== '' && !m.threadRoot)) continue;
      seen.add(m.id);
      if (created < loMs || (hiMs > 0 && created > hiMs)) continue;
      out.push(m);
      server.report.missing++;
    }
    reached = Math.max(reached, rep.lastEventAt);
    if (rep.events === 0 || rep.syncToken === '' || rep.syncToken === sync) return { messages: out, complete: true };
    if ((hiMs > 0 && reached > hiMs) || (f.lastActivity > 0 && reached >= f.lastActivity)) {
      return { messages: out, complete: true };
    }
    if (near && rep.messages.length === 0) return { messages: out, complete: true };
    near = f.lastActivity > 0 && reached >= f.lastActivity - LAST_EVENT_SLACK_MS;
    sync = rep.syncToken;
  }
}
