import { addDays } from '../rail/railTime';
import type { Kind } from './houseArchive';

export interface Period { from: string; through: string }

function slot(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return year * 36 + (month - 1) * 3 + (day < 11 ? 0 : day < 21 ? 1 : 2);
}

function first(n: number): string {
  return new Date(Date.UTC(Math.floor(n / 36), Math.floor(n % 36 / 3), n % 3 * 10 + 1)).toISOString().slice(0, 10);
}

export function issueWindow(issue: string, kind: Kind): Period {
  const start = slot(issue) - (kind === 'sale' ? 2 : 5);
  return { from: first(start), through: addDays(first(start + 1), -1) };
}

export function historyIssues(from: string, today: string, kind: Kind): string[] {
  const current = slot(today);
  const quarterStart = current - current % 9;
  const earliest = slot(from) + (kind === 'sale' ? 2 : 5);
  const issues: string[] = [];
  for (let i = current - 1; i >= Math.max(quarterStart, earliest); i--) issues.push(first(i));
  return issues;
}

export function coverage(from: string, today: string, kind: Kind, periods: Period[]) {
  const expected = issueWindow(today, kind).through;
  const missing: Period[] = [];
  let next = from;
  let published_through: string | null = null;
  for (const period of [...periods].sort((a, b) => a.from.localeCompare(b.from))) {
    if (!published_through || published_through < period.through) published_through = period.through;
    if (period.through < next) continue;
    if (next < period.from) missing.push({ from: next, through: addDays(period.from, -1) });
    next = addDays(period.through, 1);
  }
  if (next <= expected) missing.push({ from: next, through: expected });
  return {
    complete: from <= expected && !missing.length, published_through, expected_through: expected,
    basis: kind === 'sale' ? 'registration' : 'contract', missing, periods,
  };
}
