import { LineError } from './errors';
import { pageNote } from './lineNotes';
import { CHAT_TYPE_FILTERS, isChatTypeFilter, saneLimit } from './schema';

export function invalid(message: string): LineError {
  return new LineError('INVALID_ARGUMENT', message);
}

export function argOf(args: Readonly<Record<string, unknown>>, ...names: string[]): unknown {
  for (const name of names) {
    if (args[name] !== undefined && args[name] !== null) return args[name];
  }
  return undefined;
}

export function stringArg(value: unknown): string {
  if (typeof value === 'number') return String(value);
  return typeof value === 'string' ? value : '';
}

export function limitArg(value: unknown, name = 'limit'): number {
  if (value === undefined || value === null || value === '') return 0;
  const n = typeof value === 'number' ? value : /^[+-]?\d+$/.test(String(value).trim()) ? Number(String(value).trim()) : Number.NaN;
  if (!Number.isInteger(n)) throw invalid(`invalid value "${String(value)}" for ${name}: parse error`);
  if (n < 0) throw invalid(`${name} must not be negative`);
  return n;
}

const TRUE_WORDS = new Set(['1', 't', 'T', 'TRUE', 'true', 'True']);
const FALSE_WORDS = new Set(['0', 'f', 'F', 'FALSE', 'false', 'False']);

export function boolArg(value: unknown, name: string): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === 'boolean') return value;
  const text = String(value);
  if (TRUE_WORDS.has(text)) return true;
  if (FALSE_WORDS.has(text)) return false;
  throw invalid(`invalid boolean value "${text}" for ${name}: parse error`);
}

export function chatTypeArg(value: unknown): string {
  const type = stringArg(value);
  if (type && !isChatTypeFilter(type)) {
    throw invalid(`invalid chat_type: ${type} (valid: ${CHAT_TYPE_FILTERS.join(', ')})`);
  }
  return type;
}

export function orderArg(value: unknown): 'asc' | 'desc' {
  if (value === undefined || value === null || value === '') return 'desc';
  const order = stringArg(value);
  if (order !== 'asc' && order !== 'desc') throw invalid(`invalid order: ${order} (valid: asc, desc)`);
  return order;
}

export const CHAT_AND_TYPE = 'chat and chat_type cannot be combined; chat already selects one chat (its chat_type is in the output)';

export function pageEnds(rows: readonly { sent_at?: string }[]): [string, string] {
  if (rows.length === 0) return ['', ''];
  return [rows[0].sent_at ?? '', rows[rows.length - 1].sent_at ?? ''];
}

export function notesOf(...notes: (string | readonly string[])[]): string[] {
  return notes.flat().filter((note) => note !== '');
}

export function readPageNote(rows: readonly { sent_at?: string }[], limit: number, fallback: number, sinceTs: number): string[] {
  const [first, last] = pageEnds(rows);
  const next = sinceTs !== 0 ? 'newer: rerun with since <last sent_at>' : 'older: rerun with until <first sent_at>';
  return notesOf(pageNote(rows.length, saneLimit(limit, fallback), first, last, next));
}
