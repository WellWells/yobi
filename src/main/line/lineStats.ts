import { contentTypeName, saneLimit, tsToIso, type ChatType } from './schema';
import { eventSql, plainKindSql, unsentSql, type HasColumn } from './lineSearchSql';
import { LineError } from './errors';
import { colInt, colText, displaySender, goCompare, type ChatSummary, type ReaderAccess } from './readerAccess';

export interface StatsGroup {
  sender_id?: string;
  sender?: string;
  from_me?: boolean;
  day?: string;
  hour?: number;
  type?: string;
  count: number;
  first_sent_at: string;
  last_sent_at: string;
}

export interface StatsResult {
  chat_id: string;
  chat_name: string;
  chat_type: ChatType;
  by: string;
  include_events: boolean;
  total: number;
  first_sent_at?: string;
  last_sent_at?: string;
  group_count: number;
  groups: StatsGroup[];
}

function statsTypeName(code: number): string {
  if (code === -1) return 'event';
  if (code === -2) return 'unsent';
  return contentTypeName(code);
}

function sortStatsGroups(groups: StatsGroup[], by: string): void {
  if (by === 'sender' || by === 'type') {
    groups.sort((a, b) => b.count - a.count || goCompare(`${a.sender_id ?? ''}${a.type ?? ''}`, `${b.sender_id ?? ''}${b.type ?? ''}`));
  } else if (by === 'day') {
    groups.sort((a, b) => goCompare(a.day ?? '', b.day ?? ''));
  } else if (by === 'hour') {
    groups.sort((a, b) => (a.hour ?? 0) - (b.hour ?? 0));
  }
}

export const DEFAULT_STATS_LIMIT = 100;
export const STATS_GROUPINGS = ['sender', 'day', 'hour', 'type'] as const;

export interface StatsOptions {
  by?: string;
  sinceTs?: number;
  untilTs?: number;
  limit?: number;
  includeEvents?: boolean;
}

export function chatStats(
  source: Pick<ReaderAccess, 'all' | 'columns' | 'contacts' | 'ownMids'>,
  resolveChat: (arg: string) => ChatSummary,
  chatArg: string,
  opts: StatsOptions,
): StatsResult {
  const by = opts.by ?? 'sender';
  if (!(STATS_GROUPINGS as readonly string[]).includes(by)) {
    throw new LineError('INVALID_ARGUMENT', `invalid by: ${by} (valid: ${STATS_GROUPINGS.join(', ')})`);
  }
  const has: HasColumn = (c) => source.columns('_message').has(c);
  const keyExpr: Record<(typeof STATS_GROUPINGS)[number], string> = {
    sender: '_from',
    day: `strftime('%Y-%m-%d', _createdTime/1000, 'unixepoch', 'localtime')`,
    hour: `CAST(strftime('%H', _createdTime/1000, 'unixepoch', 'localtime') AS INTEGER)`,
    type: `CASE WHEN ${unsentSql(has)} THEN -2 WHEN ${eventSql(has)} THEN -1 ELSE _contentType END`,
  };
  const key = keyExpr[by as (typeof STATS_GROUPINGS)[number]];
  const chat = resolveChat(chatArg);
  const where = ['_chatId=?'];
  const params: unknown[] = [chat.chat_id];
  if (opts.sinceTs) {
    where.push('_createdTime>=?');
    params.push(opts.sinceTs * 1000);
  }
  if (opts.untilTs) {
    where.push('_createdTime<=?');
    params.push(opts.untilTs * 1000 + 999);
  }
  if (!opts.includeEvents) where.push(plainKindSql(has));
  const clause = where.join(' AND ');
  const rows = source.all(`SELECT ${key} AS k, count(*) AS c, min(_createdTime) AS mn, max(_createdTime) AS mx FROM _message WHERE ${clause} GROUP BY k`, params);
  const contactMap = source.contacts();
  const own = source.ownMids();
  const groups: StatsGroup[] = [];
  let total = 0;
  let first = 0;
  let last = 0;
  for (const row of rows) {
    const count = colInt(row.c);
    const mn = colInt(row.mn);
    const mx = colInt(row.mx);
    groups.push({ ...statsKey(by, row.k, contactMap, own), count, first_sent_at: tsToIso(mn), last_sent_at: tsToIso(mx) });
    total += count;
    if (first === 0 || mn < first) first = mn;
    last = Math.max(last, mx);
  }
  const groupCount = groups.length;
  if (by === 'sender') statsSenderNames(source, groups, clause, params, has, contactMap);
  sortStatsGroups(groups, by);
  const limit = saneLimit(opts.limit, DEFAULT_STATS_LIMIT);
  let shown = groups;
  if (by !== 'hour' && groups.length > limit) shown = by === 'day' ? groups.slice(groups.length - limit) : groups.slice(0, limit);
  const firstAt = tsToIso(first);
  const lastAt = tsToIso(last);
  return {
    chat_id: chat.chat_id,
    chat_name: chat.name,
    chat_type: chat.type,
    by,
    include_events: opts.includeEvents ?? false,
    total,
    ...(firstAt ? { first_sent_at: firstAt } : {}),
    ...(lastAt ? { last_sent_at: lastAt } : {}),
    group_count: groupCount,
    groups: shown,
  };
}

function statsKey(by: string, key: unknown, contacts: Map<string, string>, own: Set<string>): Partial<StatsGroup> {
  if (by === 'sender') {
    const id = colText(key);
    return {
      ...(id ? { sender_id: id } : {}),
      sender: contacts.get(id) || id || '(system)',
      ...(id && own.has(id) ? { from_me: true } : {}),
    };
  }
  if (by === 'day') {
    const day = colText(key);
    return day ? { day } : {};
  }
  if (by === 'hour') return { hour: colInt(key) };
  const type = statsTypeName(colInt(key));
  return type ? { type } : {};
}

function statsSenderNames(source: Pick<ReaderAccess, 'all'>, groups: StatsGroup[], clause: string, params: unknown[], has: HasColumn, contacts: Map<string, string>): void {
  const unknown = new Map<string, StatsGroup>();
  for (const group of groups) {
    if (group.sender_id && group.sender === group.sender_id) unknown.set(group.sender_id, group);
  }
  if (unknown.size === 0 || (!has('_contentInfo') && !has('_eventInfo'))) return;
  const ci = has('_contentInfo') ? '_contentInfo' : "'' AS _contentInfo";
  const ev = has('_eventInfo') ? '_eventInfo' : "'' AS _eventInfo";
  const ids = [...unknown.keys()];
  for (const row of source.all(
    `SELECT _from, max(_createdTime), ${ci}, ${ev} FROM _message WHERE ${clause} AND _from IN (${ids.map(() => '?').join(',')}) GROUP BY _from`,
    [...params, ...ids],
  )) {
    const id = colText(row._from);
    const group = unknown.get(id);
    if (group) group.sender = displaySender(contacts, id, colText(row._contentInfo), colText(row._eventInfo));
  }
}
