import { closesFence, parseFenceOpen } from './markdownFences';
import type { FenceOpen } from './markdownFences';

const MAX_ROW_LOOKAHEAD = 20;
const HEADING_RE = /^ {0,3}#{1,6}(\s|$)/;
const TRAILING_BR_RE = /<br\s*\/?>$/i;
const LEADING_BR_RE = /^<br\s*\/?>/i;

function splitCells(row: string): string[] {
  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < row.length; i++) {
    const char = row[i];
    if (char === '\\' && i + 1 < row.length) {
      current += char + row[i + 1];
      i += 1;
      continue;
    }
    if (char === '|') {
      cells.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  cells.push(current);
  return cells;
}

function isPipeRow(line: string): boolean {
  return splitCells(line).length > 1;
}

function endsWithPipe(line: string): boolean {
  const cells = splitCells(line.trimEnd());
  return cells.length > 1 && cells[cells.length - 1] === '';
}

function isDelimiterRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-') || !/^[|\s:-]+$/.test(trimmed)) return false;
  const cells = splitCells(trimmed);
  const from = cells[0].trim() === '' ? 1 : 0;
  const to = cells[cells.length - 1].trim() === '' ? cells.length - 1 : cells.length;
  const inner = cells.slice(from, to);
  return inner.length > 0 && inner.every((cell) => /^:?-+:?$/.test(cell.trim()));
}

function mergeSeam(head: string, tail: string): string {
  if (!TRAILING_BR_RE.test(head)) return `${head} ${tail}`;
  return head + tail.replace(LEADING_BR_RE, '');
}

interface JoinedRow {
  text: string;
  next: number;
}

function joinSplitRow(lines: string[], start: number, stopBeforeNewTable: boolean): JoinedRow | null {
  let text = lines[start].trimEnd();
  let index = start + 1;
  let scanned = 0;
  while (index < lines.length && scanned < MAX_ROW_LOOKAHEAD) {
    const candidate = lines[index];
    scanned += 1;
    index += 1;
    if (candidate.trim() === '') continue;
    if (parseFenceOpen(candidate) || isDelimiterRow(candidate) || HEADING_RE.test(candidate)) return null;
    if (stopBeforeNewTable && index < lines.length && isDelimiterRow(lines[index]) && endsWithPipe(lines[index])) {
      return null;
    }
    text = mergeSeam(text, candidate.trimStart());
    if (endsWithPipe(text)) return { text, next: index };
  }
  return null;
}

interface TableHead {
  text: string;
  delimiter: number;
}

function innerCellCount(row: string): number {
  const cells = splitCells(row.trim());
  const from = cells[0].trim() === '' ? 1 : 0;
  const to = cells.length > 1 && cells[cells.length - 1].trim() === '' ? cells.length - 1 : cells.length;
  return to - from;
}

function tableHeadAt(lines: string[], index: number): TableHead | null {
  const line = lines[index];
  if (!isPipeRow(line)) return null;

  const closedDelimiter = (at: number): boolean =>
    at < lines.length && isDelimiterRow(lines[at]) && endsWithPipe(lines[at]);

  if (endsWithPipe(line)) {
    return closedDelimiter(index + 1) ? { text: line, delimiter: index + 1 } : null;
  }

  const joined = joinSplitRow(lines, index, false);
  if (!joined || !closedDelimiter(joined.next)) return null;
  if (innerCellCount(joined.text) !== innerCellCount(lines[joined.next])) return null;
  return { text: joined.text, delimiter: joined.next };
}

function collectBody(lines: string[], start: number, out: string[]): number {
  let index = start;
  while (index < lines.length) {
    const row = lines[index];
    if (row.trim() === '' || !isPipeRow(row) || parseFenceOpen(row)) break;
    if (endsWithPipe(row)) {
      out.push(row);
      index += 1;
      continue;
    }
    const joined = joinSplitRow(lines, index, true);
    if (!joined) {
      out.push(row);
      index += 1;
      continue;
    }
    out.push(joined.text);
    index = joined.next;
  }
  return index;
}

export function repairSplitTableRows(markdown: string): string {
  if (!markdown.includes('|')) return markdown;
  const lines = markdown.split('\n');
  const out: string[] = [];
  let fence: FenceOpen | null = null;
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (fence) {
      out.push(line);
      if (closesFence(line, fence)) fence = null;
      index += 1;
      continue;
    }

    const open = parseFenceOpen(line);
    if (open) {
      out.push(line);
      fence = open;
      index += 1;
      continue;
    }

    const head = tableHeadAt(lines, index);
    if (head) {
      out.push(head.text, lines[head.delimiter]);
      index = collectBody(lines, head.delimiter + 1, out);
      continue;
    }

    out.push(line);
    index += 1;
  }

  return out.join('\n');
}

export const MARKDOWN_TABLE_CELLS_MAX = 6_000;

export function tooManyTableCells(markdown: string): boolean {
  let cells = 0;
  let columns = 0;
  let fence: FenceOpen | null = null;
  for (const line of markdown.split(/\r?\n/)) {
    if (fence) {
      if (closesFence(line, fence)) fence = null;
      continue;
    }
    fence = parseFenceOpen(line);
    const row = line.replace(/^[\s>]+/, '');
    const pipes = row.split('|').length - 1;
    if (fence || !row) columns = 0;
    else if (isDelimiterRow(row)) columns = pipes + 1;
    if (columns > 0) cells += Math.max(columns, pipes);
    if (cells > MARKDOWN_TABLE_CELLS_MAX) return true;
  }
  return false;
}
