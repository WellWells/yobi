import { closesFence, parseFenceOpen, type FenceOpen } from '../../shared/markdownFences';

export interface ListMark {
  item: boolean;
  depth: number;
}

type LineRole = 'blank' | 'marker' | 'text' | 'fenced';

const QUOTE_PREFIX_RE = /^(?:> ?)*/;
const LIST_MARKER_RE = /^(?:[*+-]|\d{1,9}[.)]) +/;

function quotePrefix(line: string): string {
  return QUOTE_PREFIX_RE.exec(line)?.[0] ?? '';
}

function indented(line: string, columns: number, prefix: string): string {
  const start = line.startsWith(prefix) ? prefix.length : 0;
  return `${line.slice(0, start)}${' '.repeat(columns)}${line.slice(start)}`;
}

function afterPrefix(line: string, prefix: string): string {
  return line.startsWith(prefix) ? line.slice(prefix.length) : line;
}

function sameBlock(previous: string, line: string): boolean {
  if (quotePrefix(previous) && quotePrefix(line)) return true;
  return previous.startsWith('|') && line.startsWith('|');
}

function lineRoles(lines: readonly string[]): LineRole[] {
  let fence: FenceOpen | null = null;
  let fencePrefix = '';
  return lines.map((line) => {
    if (fence) {
      if (closesFence(afterPrefix(line, fencePrefix), fence)) fence = null;
      return 'fenced';
    }
    const body = afterPrefix(line, quotePrefix(line));
    if (body.trim() === '') return 'blank';
    if (LIST_MARKER_RE.test(body)) return 'marker';
    fence = parseFenceOpen(body);
    fencePrefix = quotePrefix(line);
    return 'text';
  });
}

export function restoreListNesting(copied: string, outline: readonly ListMark[]): string {
  if (!outline.some((mark) => !mark.item || mark.depth > 1)) return copied;
  const lines = copied.split('\n');
  const roles = lineRoles(lines);
  const itemLines = roles.filter((role) => role === 'marker').length;
  if (itemLines !== outline.filter((mark) => mark.item).length) return copied;

  const out: string[] = [];
  const contentColumn = [0];
  let next = 0;
  let open: number | null = null;
  let fenceColumn = 0;
  let listPrefix = '';

  for (const [index, line] of lines.entries()) {
    const role = roles[index];
    if (role === 'fenced') {
      out.push(line.trim() === '' ? line : indented(line, fenceColumn, listPrefix));
    } else if (role === 'blank') {
      open = null;
      out.push(line);
    } else if (role === 'marker') {
      while (!outline[next].item) next += 1;
      const { depth } = outline[next];
      next += 1;
      const column = contentColumn[depth - 1];
      listPrefix = quotePrefix(line);
      const marker = LIST_MARKER_RE.exec(line.slice(listPrefix.length))?.[0] ?? '';
      contentColumn[depth] = column + marker.length;
      open = contentColumn[depth];
      out.push(indented(line, column, listPrefix));
    } else {
      const mark = outline[next];
      const continues = open !== null && sameBlock(lines[index - 1], line);
      if (mark && !mark.item && !continues) {
        next += 1;
        open = contentColumn[mark.depth];
        if (out.length > 0 && out[out.length - 1].trim() !== '') out.push('');
      }
      fenceColumn = open ?? 0;
      out.push(indented(line, fenceColumn, listPrefix));
    }
  }
  return out.join('\n');
}
