import type { ReaderAccess } from './reader';
import { saneLimit, type ParsedMessage } from './schema';
import { untilMs } from './lineFreshness';

export const DEFAULT_READ_LIMIT = 200;
export const DEFAULT_READ_RANGE_LIMIT = 500;

export interface RangeOptions {
  sinceSec: number;
  untilSec: number;
  limit?: number;
}

export function effectiveReadLimit(opt: RangeOptions): number {
  return saneLimit(opt.limit, opt.sinceSec !== 0 || opt.untilSec !== 0 ? DEFAULT_READ_RANGE_LIMIT : DEFAULT_READ_LIMIT);
}

export interface Timed {
  msg: ParsedMessage;
  created: number;
  main: boolean;
}

export function readRange(acc: ReaderAccess, chatId: string, opt: RangeOptions): Timed[] {
  let where = '_chatId=?';
  const params: unknown[] = [chatId];
  if (opt.sinceSec !== 0) {
    where += ' AND _createdTime>=?';
    params.push(opt.sinceSec * 1000);
  }
  if (opt.untilSec !== 0) {
    where += ' AND _createdTime<=?';
    params.push(untilMs(opt.untilSec));
  }
  const newest = opt.sinceSec === 0;
  const rows = acc.all(`SELECT * FROM _message WHERE ${where} ORDER BY _createdTime ${newest ? 'DESC' : 'ASC'} LIMIT ?`, [...params, effectiveReadLimit(opt)]);
  if (newest) rows.reverse();
  const parse = acc.parser();
  return rows.map((row) => ({ msg: parse(row), created: Number(row._createdTime) || 0, main: false }));
}

export function pageSpan(lo: number, hi: number, first: number, last: number, fromSince: boolean): { lo: number; hi: number } {
  return fromSince ? { lo, hi: Math.floor(last / 1000) * 1000 + 999 } : { lo: Math.floor(first / 1000) * 1000, hi };
}

export function rangeMs(sinceSec: number, untilSec: number): { lo: number; hi: number } {
  return { lo: sinceSec !== 0 ? sinceSec * 1000 : 0, hi: untilSec !== 0 ? untilMs(untilSec) : 0 };
}

export function inSpan(all: Timed[], lo: number, hi: number): Timed[] {
  return all.filter((t) => t.created >= lo && (hi === 0 || t.created <= hi));
}

export function limitTimed(all: Timed[], limit: number, fromStart: boolean): Timed[] {
  if (all.length <= limit) return all;
  return fromStart ? all.slice(0, limit) : all.slice(all.length - limit);
}

export function sortTimed(all: Timed[]): void {
  all.sort((a, b) => (a.created !== b.created ? a.created - b.created : Number(b.main && !a.main) - Number(a.main && !b.main)));
}
