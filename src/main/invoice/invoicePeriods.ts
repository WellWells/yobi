import { isOffDay } from '../metro/taiwanCalendar';
import { addDays } from '../rail/railTime';

export const ROC_OFFSET = 1_911;

export interface PeriodRef {
  year: number;
  startMonth: number;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

export function periodCode(ref: PeriodRef): string {
  return `${ref.year - ROC_OFFSET}${pad2(ref.startMonth)}`;
}

export function periodFromCode(code: string): PeriodRef | null {
  const m = /^(\d{2,3})(\d{2})$/.exec(code.trim());
  if (!m) return null;
  return periodOf(Number(m[1]) + ROC_OFFSET, Number(m[2]), true);
}

function periodOf(year: number, month: number, mustStart = false): PeriodRef | null {
  if (!Number.isInteger(year) || year < 2_000 || year > 2_200 || !(month >= 1 && month <= 12)) return null;
  if (mustStart && month % 2 === 0) return null;
  return { year, startMonth: month % 2 === 1 ? month : month - 1 };
}

export function periodIndex(ref: PeriodRef): number {
  return ref.year * 12 + ref.startMonth - 1;
}

export function taipeiDate(at: Date): string {
  return new Date(at.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}

export function drawDateOf(ref: PeriodRef): string {
  const monthIndex = ref.startMonth + 1;
  const year = ref.year + Math.floor(monthIndex / 12);
  return `${year}-${pad2((monthIndex % 12) + 1)}-25`;
}

function shiftMonth(date: string, months: number, day: number): string {
  const [y, m] = date.split('-').map(Number);
  const index = y * 12 + (m - 1) + months;
  return `${Math.floor(index / 12)}-${pad2((index % 12) + 1)}-${pad2(day)}`;
}

export function claimWindowOf(drawnAt: string): { from: string; until: string } {
  let until = shiftMonth(drawnAt, 4, 5);
  for (let guard = 0; guard < 14 && isOffDay(until); guard++) until = addDays(until, 1);
  return { from: shiftMonth(drawnAt, 1, 6), until };
}

export type PeriodSelection =
  | { kind: 'default' }
  | { kind: 'latest' }
  | { kind: 'all' }
  | { kind: 'period'; ref: PeriodRef };

const LATEST_WORDS = new Set(['latest', 'current', 'newest', 'last', '最新', '最新一期', '本期', '這期', '这期', '這一期', '这一期']);
const ALL_WORDS = new Set(['all', '全部', '所有', '所有期別']);

function yearOf(raw: string): number {
  const n = Number(raw);
  return raw.length <= 3 ? n + ROC_OFFSET : n;
}

export function parsePeriodInput(raw: string): PeriodSelection | null {
  const text = raw.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, '');
  if (!text) return { kind: 'default' };
  if (LATEST_WORDS.has(text)) return { kind: 'latest' };
  if (ALL_WORDS.has(text)) return { kind: 'all' };
  const compact = /^(\d{3})(\d{2})$/.exec(text) ?? /^(\d{4})(\d{2})$/.exec(text);
  if (compact) {
    const ref = periodOf(yearOf(compact[1]), Number(compact[2]));
    return ref ? { kind: 'period', ref } : null;
  }
  const date = /^(\d{3,4})(?:([-/.])(\d{1,2})\2(\d{1,2})|年(\d{1,2})月(\d{1,2})日?)$/.exec(text);
  if (date) {
    const day = Number(date[4] ?? date[6]);
    const ref = day >= 1 && day <= 31 ? periodOf(yearOf(date[1]), Number(date[3] ?? date[5])) : null;
    return ref ? { kind: 'period', ref } : null;
  }
  const span = /^(\d{3,4})[-/.年](\d{1,2})(?:月?[-~～–—至到/](\d{1,2}))?月?(?:份)?$/.exec(text);
  if (!span) return null;
  const first = Number(span[2]);
  const ref = periodOf(yearOf(span[1]), first);
  if (!ref) return null;
  if (span[3] !== undefined && !(first % 2 === 1 && Number(span[3]) === first + 1)) return null;
  return { kind: 'period', ref };
}
