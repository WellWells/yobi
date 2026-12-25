import { orderArg } from './lineArgs';
import { DEFAULT_CONTACTS_LIMIT } from './lineContacts';
import { fieldsArg, selectFields } from './lineFields';
import { isLimitNote, limitNote, nextPage, pageNote, TOOL_WORDS } from './lineNotes';
import { DEFAULT_UNREAD_CHATS } from './lineUnread';
import { DEFAULT_FIND_FILE_LIMIT } from './reader';
import { rowMs, saneLimit, tsToIso } from './schema';

const MORE = 'raise limit (max 5000) or add a query';

interface MergeRule {
  key: string;
  at?: string;
  limitArg: string;
  fallback: number;
  next?: string;
  ordered?: boolean;
  byChat?: boolean;
}

export const ACROSS_ACCOUNTS: Readonly<Record<string, MergeRule>> = {
  line_list_chats: { key: 'chat_id', at: 'last_message_at', limitArg: 'limit', fallback: 50, next: MORE },
  line_get_contacts: { key: 'contact_id', limitArg: 'limit', fallback: DEFAULT_CONTACTS_LIMIT, next: MORE },
  line_search_messages: { key: 'id', at: 'sent_at', limitArg: 'limit', fallback: 50, ordered: true, byChat: true },
  line_find_file: { key: 'id', at: 'sent_at', limitArg: 'limit', fallback: DEFAULT_FIND_FILE_LIMIT, ordered: true },
  line_get_unread: { key: 'chat_id', at: 'last_activity_at', limitArg: 'limit_chats', fallback: DEFAULT_UNREAD_CHATS, next: `raise ${TOOL_WORDS.limitChats}` },
};

export function mergeByTime<T>(rows: T[], at: (row: T) => number, asc: boolean, limit: number): T[] {
  const sorted = [...rows].sort((a, b) => {
    const x = at(a);
    const y = at(b);
    if (x === y) return 0;
    if (x === 0) return 1;
    if (y === 0) return -1;
    return asc ? x - y : y - x;
  });
  return limit > 0 ? sorted.slice(0, limit) : sorted;
}

function timeOf(row: Readonly<Record<string, unknown>>, field: string): number {
  const kept = rowMs(row);
  if (kept !== undefined) return kept;
  const text = row[field];
  const ms = typeof text === 'string' && text ? Date.parse(text) : Number.NaN;
  return Number.isFinite(ms) ? ms : 0;
}

export interface AccountPart {
  handle: string;
  value: unknown;
}

function rowsOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
}

export function withoutRepeats(tool: string, parts: readonly AccountPart[], same: ReadonlyMap<string, string>): AccountPart[] {
  const { key } = ACROSS_ACCOUNTS[tool];
  return parts.map((part) => {
    const current = parts.find((p) => p.handle === same.get(part.handle));
    if (!current) return part;
    const seen = new Set(rowsOf(current.value).map((row) => row[key]));
    return { handle: part.handle, value: rowsOf(part.value).filter((row) => row[key] === undefined || !seen.has(row[key])) };
  });
}

interface MergeRow {
  row: Record<string, unknown>;
  ms: number;
}

function mergedPageNote(rows: readonly MergeRow[], field: string, limit: number, asc: boolean, named: boolean): string {
  const end = (r: MergeRow | undefined): string => {
    const text = r?.row[field];
    return typeof text === 'string' && text ? text : tsToIso(r?.ms);
  };
  return pageNote(rows.length, limit, end(rows[0]), end(rows[rows.length - 1]), nextPage(asc ? 'asc' : 'desc'), named);
}

export function mergeAcross(tool: string, parts: readonly AccountPart[], args: Readonly<Record<string, unknown>>): { value: unknown[]; notes: string[] } {
  const rule = ACROSS_ACCOUNTS[tool];
  const field = rule.at;
  const rows: MergeRow[] = parts.flatMap((part) => rowsOf(part.value).map((row) => ({
    row: { account: part.handle, ...row } as Record<string, unknown>,
    ms: field ? timeOf(row, field) : 0,
  })));
  const limit = saneLimit(args[rule.limitArg], rule.fallback);
  const asc = rule.ordered === true && orderArg(args.order) === 'asc';
  const merged = field ? mergeByTime(rows, (r) => r.ms, asc, limit) : rows.slice(0, limit);
  const fields = fieldsArg(tool, args.fields);
  const note = rule.next ? limitNote(merged.length, limit, rule.next) : mergedPageNote(merged, field ?? '', limit, asc, fields !== null || rule.byChat === true);
  return { value: selectFields(merged.map((r) => r.row), fields), notes: note ? [note] : [] };
}

export function accountNotes(handle: string, notes: readonly string[]): string[] {
  return notes.filter((note) => !isLimitNote(note)).map((note) => `${handle}: ${note}`);
}
