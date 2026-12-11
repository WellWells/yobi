import { BODY_VETO, mathSpans } from '../../../shared/inlineMathDelimiters';

export interface PromptTextSegment {
  kind: 'text';
  value: string;
}

export interface PromptMathSegment {
  kind: 'math';
  tex: string;
  display: boolean;
  source: string;
}

export type PromptSegment = PromptTextSegment | PromptMathSegment;

const STATEMENT_END = /(?<!\\);[ \t]*$/m;

const CODE_EDGE = /^[)\]},:;"”'’*/?>]|^\.(?!\d)|["“‘(/]$|(?<![\^_])[*-]$/;

function isCode(body: string, display: boolean, before = '', after = ''): boolean {
  if (STATEMENT_END.test(body)) return true;
  if (display) return false;
  return /^\s|\s$/.test(body) || BODY_VETO.test(body) || CODE_EDGE.test(body) || /\w/.test(before) || /[\w({]/.test(after);
}

export function promptMathSegments(text: string): PromptSegment[] {
  const spans = mathSpans(text);
  if (spans.length === 0) return text ? [{ kind: 'text', value: text }] : [];

  const segments: PromptSegment[] = [];
  let cursor = 0;
  for (const { start, end } of spans) {
    const raw = text.slice(start, end);
    const isDouble = raw.startsWith('$$');
    const tex = (isDouble ? raw.slice(2, -2) : raw.slice(1, -1)).trim();
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = text.indexOf('\n', end);
    const ownLine = !text.slice(lineStart, start).trim() && !text.slice(end, lineEnd < 0 ? text.length : lineEnd).trim();
    const display = isDouble && ownLine;
    if (isDouble && isCode(raw.slice(2, -2), display, text[start - 1], text[end])) continue;

    let from = start;
    let to = end;
    if (display) {
      from = Math.max(lineStart, cursor);
      if (from > cursor && text[from - 1] === '\n') from -= 1;
      to = lineEnd < 0 ? text.length : lineEnd + 1;
    }
    if (from > cursor) segments.push({ kind: 'text', value: text.slice(cursor, from) });
    segments.push({ kind: 'math', tex, display, source: text.slice(from, to) });
    cursor = to;
  }
  if (cursor < text.length) segments.push({ kind: 'text', value: text.slice(cursor) });
  return segments;
}
