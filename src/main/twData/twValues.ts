export function numberOrNull(text: unknown): number | null {
  if (typeof text === 'number') return Number.isFinite(text) ? text : null;
  if (typeof text !== 'string') return null;
  const clean = text.replaceAll(',', '').trim();
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(clean) ? Number(clean) : null;
}

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

export function rocDay(text: unknown): string | null {
  const match = /^(\d{2,3})\/?(\d{2})\/?(\d{2})$/u.exec(String(text ?? '').trim());
  return match ? isoDate(Number(match[1]) + 1_911, Number(match[2]), Number(match[3])) : null;
}

export function rocMonth(text: unknown): string | null {
  const day = rocDay(`${String(text ?? '').trim()}01`);
  return day ? day.slice(0, 7) : null;
}

export function compactTime(text: unknown): string | null {
  const digits = String(text ?? '').trim();
  const match = digits ? /^(\d{2})(\d{2})(\d{2})$/u.exec(digits.padStart(6, '0')) : null;
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || Number(match[3]) > 59) return null;
  return `${match[1]}:${match[2]}:${match[3]}`;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endRow = (): void => {
    row.push(cell);
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
    cell = '';
  };
  const source = text.replace(/^﻿/u, '');
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (source[i + 1] === '"') { cell += '"'; i += 1; }
      else quoted = false;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === ',') { row.push(cell); cell = ''; }
    else if (char === '\n') endRow();
    else if (char !== '\r') cell += char;
  }
  if (cell !== '' || row.length > 0) endRow();
  return rows;
}

export function csvRecords(text: string, needed: readonly string[]): Record<string, string>[] {
  const [header = [], ...rows] = parseCsv(text);
  const names = header.map((name) => name.trim());
  requireFields(names, needed, 'CSV');
  return rows.map((row) => Object.fromEntries(names.map((name, i) => [name, (row[i] ?? '').trim()])));
}

export function jsonRecords(body: Buffer, needed: readonly string[], aliases: Readonly<Record<string, string>> = {}): Record<string, unknown>[] {
  const parsed = JSON.parse(body.toString('utf8').replace(/^﻿/u, '')) as unknown;
  if (!Array.isArray(parsed)) throw new Error('the official file is not a list');
  const rows = parsed.map((row) => Object.fromEntries(Object.entries(row as object).map(([key, value]) => [aliases[key.trim()] ?? key.trim(), value])));
  if (rows.length > 0) requireFields(Object.keys(rows[0]), needed, 'file');
  return rows;
}

function requireFields(present: readonly string[], needed: readonly string[], what: string): void {
  const missing = needed.filter((name) => !present.includes(name));
  if (missing.length > 0) throw new Error(`the official ${what} has no column ${missing.join(', ')}`);
}
