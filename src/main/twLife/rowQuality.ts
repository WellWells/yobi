import { parseCsv } from '../twData/twValues';

type Row = Record<string, unknown>;

export function jsonRows(text: string): Row[] {
  const input: unknown = JSON.parse(text.trim());
  if (!Array.isArray(input)) throw new Error('Expected an array of records');
  return input.map((row) => row && typeof row === 'object'
    ? Object.fromEntries(Object.entries(row).map(([key, value]) => [key.trim(), value]))
    : {});
}

export function tableRows(text: string, needed: string[], bilingual = false): Record<string, string>[] {
  const [header = [], ...rows] = parseCsv(text);
  const keys = header.map((key) => key.trim());
  if (!needed.every((key) => keys.includes(key))) throw new Error('Missing required CSV columns');
  if (bilingual && rows[0]?.[keys.indexOf('編號')]?.trim() === 'serial number') rows.shift();
  return rows.map((cells) => cells.length !== keys.length ? {} :
    Object.fromEntries(keys.map((key, i) => [key, cells[i]])));
}

export function checkedRows<T extends Row, R>(input: T[], parse: (row: T) => R[]) {
  let skipped_rows = 0;
  const rows: R[] = [];
  for (const row of input) {
    try {
      rows.push(...parse(row));
    } catch {
      skipped_rows++;
    }
  }
  if (skipped_rows * 20 > input.length) throw new Error(`Invalid rows: ${skipped_rows}/${input.length}`);
  return { rows, skipped_rows };
}

export function skipped(values: { skipped_rows: number }[]) {
  const count = values.reduce((sum, value) => sum + value.skipped_rows, 0);
  return count ? { skipped_rows: count } : {};
}
