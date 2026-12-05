import { tsToIso } from './schema';
import { readCall, TOOL_WORDS } from './lineNotes';

export { readCall, TOOL_WORDS } from './lineNotes';

export type Query = (sql: string, params?: unknown[]) => Record<string, unknown>[];

export const STALE_SLACK_MS = 60_000;

export interface Freshness {
  chatId: string;
  lastActivity: number;
  lastMissing: boolean;
  newestStored: number;
  oldestStored: number;
  oldestId: string;
}

export function timeIso(ms: number): string {
  return ms ? (tsToIso(ms) ?? '') : '';
}

export function untilMs(sec: number): number {
  return sec * 1000 + 999;
}

export function isStale(f: Freshness): boolean {
  return f.lastMissing || f.lastActivity > f.newestStored + STALE_SLACK_MS;
}

export function isBehind(f: Freshness): boolean {
  return f.lastActivity > f.newestStored + STALE_SLACK_MS;
}

export function staleFor(f: Freshness, untilSec: number): boolean {
  if (!isStale(f) || untilSec === 0) return isStale(f);
  if (f.newestStored === 0) return untilMs(untilSec) >= f.lastActivity;
  return untilMs(untilSec) > f.newestStored + STALE_SLACK_MS;
}

function columnsOf(query: Query, table: string): Set<string> {
  return new Set(query(`SELECT name FROM pragma_table_info('${table}')`).map((row) => String(row.name)));
}

function chatStateSql(query: Query): string {
  const chat = columnsOf(query, '_chat');
  const lm = chat.has('_lastMessage') ? '_lastMessage' : 'NULL';
  const lu = chat.has('_lastUpdatedTime') ? '_lastUpdatedTime' : 'NULL';
  const missing = columnsOf(query, '_message').has('_id') ? "lid<>'' AND NOT EXISTS(SELECT 1 FROM _message m WHERE m._id=x.lid)" : '0';
  return `SELECT _id, max(coalesce(lu,0), lct) AS activity, ${missing} AS missing,
 coalesce((SELECT max(_createdTime) FROM _message m WHERE m._chatId=x._id),0) AS newest,
 coalesce((SELECT min(_createdTime) FROM _message m WHERE m._chatId=x._id),0) AS oldest
FROM (SELECT _id, ${lu} AS lu,
 CASE WHEN json_valid(${lm}) THEN coalesce(json_extract(${lm},'$.id'),'') ELSE '' END AS lid,
 CASE WHEN json_valid(${lm}) THEN coalesce(json_extract(${lm},'$.createdTime'),0) ELSE 0 END AS lct
 FROM _chat WHERE ? IN ('', _id)) x
ORDER BY 2 DESC`;
}

export function chatStates(query: Query, chatId = ''): Freshness[] {
  return query(chatStateSql(query), [chatId]).map((row) => ({
    chatId: String(row._id ?? ''),
    lastActivity: Number(row.activity) || 0,
    lastMissing: (Number(row.missing) || 0) !== 0,
    newestStored: Number(row.newest) || 0,
    oldestStored: Number(row.oldest) || 0,
    oldestId: '',
  }));
}

export function freshness(query: Query, chatId: string): Freshness | null {
  return chatStates(query, chatId)[0] ?? null;
}

export function chatFreshness(query: Query, chatId: string): Freshness | null {
  const f = freshness(query, chatId);
  if (!f || f.oldestStored === 0) return f;
  const row = query('SELECT _id FROM _message WHERE _chatId=? ORDER BY _createdTime ASC LIMIT 1', [chatId])[0];
  f.oldestId = String(row?._id ?? '');
  return f;
}

export interface ChatOption {
  hidden: boolean;
  muted: boolean;
}

export function chatOptions(query: Query): Map<string, ChatOption> {
  const out = new Map<string, ChatOption>();
  for (const row of query('SELECT _id, _hidden, _notification FROM _chatOption')) {
    out.set(String(row._id ?? ''), { hidden: Number(row._hidden) === 1, muted: row._notification != null && Number(row._notification) === 0 });
  }
  return out;
}

export function isOpenChat(id: string): boolean {
  return id.startsWith('m');
}

export function isThreadChat(id: string): boolean {
  return id.startsWith('t');
}

export type ServerHint = 'read' | 'offline' | 'none' | 'saved';

export function historyHint(hint: ServerHint, opts: { saved?: boolean; offline?: boolean }): ServerHint {
  if (opts.saved) return 'saved';
  if (opts.offline && hint === 'none') return 'offline';
  return hint;
}

export function serverAdvice(chatId: string, hint: ServerHint): string {
  if (!isThreadChat(chatId) && !isOpenChat(chatId)) return '';
  const what = isOpenChat(chatId) ? 'the missing messages' : 'them';
  if (hint === 'read') return `${readCall(chatId)} reads ${what} from LINE's server`;
  if (hint === 'offline') return `without ${TOOL_WORDS.offline}, ${TOOL_WORDS.self} reads ${what} from LINE's server`;
  return '';
}

export function threadsNotReadNote(chatId: string, threads: number, replies: number, hint: ServerHint): string {
  if (threads === 0) return '';
  const note = `note: the output has no replies from ${threads} thread(s) active in this span (${replies} replies by LINE's count)`;
  if (hint === 'saved') return `${note}. Only this account's saved history is available.`;
  const pc = `${note}: LINE for PC does not store thread replies`;
  const advice = serverAdvice(chatId, hint);
  return advice ? `${pc}; ${advice}` : pc;
}

export function staleNote(chatId: string, f: Freshness, hint: ServerHint): string {
  const activity = timeIso(f.lastActivity) || 'a message that is not stored';
  const newest = timeIso(f.newestStored);
  const stored = newest ? `the newest stored message is ${newest}` : 'no stored messages';
  if (hint === 'saved') return `note: chat ${chatId} has activity up to ${activity} (${stored}). Only this account's saved history is available.`;
  const advice = serverAdvice(chatId, hint);
  if (isThreadChat(chatId)) {
    const n = `note: thread chat ${chatId} has activity up to ${activity} but ${stored}; thread replies are not stored on this PC`;
    return advice ? `${n}; ${advice}` : n;
  }
  const n = `note: chat ${chatId} has activity up to ${activity} but ${stored}; open the chat in LINE to sync`;
  return advice ? `${n}, or ${advice}` : n;
}

export function historyNote(
  chatId: string,
  f: Freshness | null,
  shownIds: readonly (string | undefined)[],
  sinceSec: number,
  untilSec: number,
  hint: ServerHint,
): string {
  const location = hint === 'saved' ? "in this account's saved history" : 'on this PC';
  const n = storedSpanNote(chatId, f, shownIds, sinceSec, untilSec, location);
  if (!n || !isThreadChat(chatId)) return n;
  if (hint === 'saved') return `${n}. Additional thread replies cannot be fetched for this login.`;
  const advice = serverAdvice(chatId, hint);
  return `${n}; LINE for PC does not store thread replies${advice ? `: ${advice}` : ''}`;
}

function storedSpanNote(
  chatId: string,
  f: Freshness | null,
  shownIds: readonly (string | undefined)[],
  sinceSec: number,
  untilSec: number,
  location: string,
): string {
  if (!f) return '';
  if (f.oldestStored === 0) {
    return staleFor(f, untilSec) ? '' : `note: chat ${chatId} has no messages stored ${location}`;
  }
  const oldest = timeIso(f.oldestStored);
  if (shownIds.length === 0) {
    const n = `note: chat ${chatId} has no stored messages in this range; its stored messages span ${oldest} to ${timeIso(f.newestStored)}`;
    return untilSec !== 0 && untilMs(untilSec) < f.oldestStored ? `${n}; older history is not ${location}` : n;
  }
  if (sinceSec !== 0 && sinceSec >= Math.floor(f.oldestStored / 1000)) return '';
  if (f.oldestId && shownIds.includes(f.oldestId)) {
    return `note: reached the oldest message stored for chat ${chatId} (${oldest}); older history is not ${location}`;
  }
  return '';
}

export interface OnlineReport {
  calls: number;
  threads: number;
  threadsLeft: number;
  missing: number;
  failed: string[];
  cut: string[];
  unavailable: string;
  shortThreads: number;
  shortReplies: number;
  timeUp: boolean;
}

export function emptyOnlineReport(): OnlineReport {
  return { calls: 0, threads: 0, threadsLeft: 0, missing: 0, failed: [], cut: [], unavailable: '', shortThreads: 0, shortReplies: 0, timeUp: false };
}

export const ONLINE_BUDGET_SECONDS = 75;

export const MAX_READ_THREADS = 100;

export function onlineNotes(rep: OnlineReport): string[] {
  const out: string[] = [];
  if (rep.unavailable) out.push(`note: LINE's server could not be reached, so the output has only what this PC stores: ${rep.unavailable}`);
  if (rep.timeUp) {
    out.push(`note: stopped reading from LINE's server after ${ONLINE_BUDGET_SECONDS} seconds, the most one call of ${TOOL_WORDS.self} spends there, so not everything this PC lacks was read; narrow ${TOOL_WORDS.since}/${TOOL_WORDS.until} or lower ${TOOL_WORDS.maxThreads}`);
  }
  for (const f of rep.failed) out.push(`note: LINE's server did not return ${f}`);
  for (const c of rep.cut) {
    out.push(isThreadChat(c)
      ? `note: not every reply was read from LINE's server for thread ${c}; narrow ${TOOL_WORDS.since}`
      : `note: not every message this PC lacks was read from LINE's server for ${c}; open the chat in LINE to sync it`);
  }
  if (rep.shortThreads > 0) {
    out.push(`note: LINE's server has ${rep.shortReplies} fewer replies than LINE counts in ${rep.shortThreads} thread(s): it no longer keeps replies older than about 5 months, and LINE's count can include replies that were removed`);
  }
  if (rep.threadsLeft > 0) {
    out.push(`note: ${rep.threadsLeft} more thread(s) may have replies in this span and were not read; narrow ${TOOL_WORDS.since}/${TOOL_WORDS.until} or raise ${TOOL_WORDS.maxThreads} (at most ${MAX_READ_THREADS})`);
  }
  if (rep.calls === 0) return out;
  const got: string[] = [];
  if (rep.missing > 0) got.push(`${rep.missing} message(s) this PC does not store`);
  if (rep.threads > 0) got.push(`the replies of ${rep.threads} thread(s)`);
  if (got.length === 0) got.push('nothing new');
  out.push(`note: read ${got.join(' and ')} from LINE's server in ${rep.calls} call(s); ${TOOL_WORDS.search} and ${TOOL_WORDS.stats} do not see them`);
  return out;
}
