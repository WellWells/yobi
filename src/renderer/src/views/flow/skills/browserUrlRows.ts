import { looksLikeWebUrl, parseJsonStringArray, splitUrlListText } from '../../../../../shared/urlRows';
import { isFetchableWebUrl } from '../../../../../shared/webUrl';

export function parseBrowserUrlRows(value: string): string[] {
  const trimmed = value.trim();
  if (trimmed.startsWith('[')) {
    const parsed = parseJsonStringArray(trimmed);
    if (!parsed) return [value];
    return parsed.length > 0 ? parsed : [''];
  }
  const rows = splitUrlListText(value);
  return rows.length > 0 ? rows : [''];
}

export function serializeBrowserUrlRows(rows: string[]): string {
  const filled = rows.filter((row) => row.trim() !== '');
  if (filled.length === 0) return '';
  if (filled.length === 1 && !/[,\r\n]/.test(filled[0]) && !filled[0].trim().startsWith('[')) return filled[0];
  return JSON.stringify(filled);
}

export function browserPages(config: Record<string, string>): string[] {
  const url = config.url ?? '';
  const rows = parseBrowserUrlRows(url);
  if (rows.length < 2 || rows.some((row) => /\{\{/.test(row))) return [];
  if (!parseJsonStringArray(url.trim()) && !rows.every((row) => isFetchableWebUrl(row) && looksLikeWebUrl(row))) return [];
  return rows.map((_, index) => `page${index + 1}`);
}

export function pasteBrowserUrlRows(value: string, start: number, end: number, pasted: string): string[] | null {
  const trimmed = pasted.trim();
  const lines = pasted.split(/\r\n|[\r\n]/).map((line) => line.trim()).filter(Boolean);
  const candidates = parseBrowserUrlRows(pasted);
  const rows = trimmed.startsWith('[') ? candidates : lines.length > 1 ? lines : candidates;
  if (!trimmed.startsWith('[') && lines.length < 2 && !rows.every((row) => /^https?:\/\//i.test(row) || /^\{\{[^}]+\}\}$/.test(row))) return null;
  if (rows.length < 2 && !pasted.trim().startsWith('[')) return null;
  if (rows.length === 1 && rows[0] === pasted) return null;
  rows[0] = `${value.slice(0, start)}${rows[0]}`;
  const last = rows.length - 1;
  rows[last] = `${rows[last]}${value.slice(end)}`;
  return rows;
}
