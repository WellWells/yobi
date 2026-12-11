import { MAX_FENCE_INDENT, closesFence, parseFenceOpen } from './markdownFences';
import type { FenceOpen } from './markdownFences';

const MASK = '\u0000';

const ALNUM = /[0-9A-Za-z]/;
const DIGIT = /[0-9]/;
const SPACE = /\s/;

export const BODY_VETO = /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef\u0000\n]|\]\(/;

function findCodeSpanEnd(line: string, from: number, length: number): number {
  let index = from;
  while (index < line.length) {
    if (line[index] !== '`') {
      index += 1;
      continue;
    }
    let run = 0;
    while (line[index + run] === '`') run += 1;
    if (run === length) return index;
    index += run;
  }
  return -1;
}

function maskInlineCode(line: string): string {
  if (!line.includes('`')) return line;
  let out = '';
  let index = 0;
  while (index < line.length) {
    const char = line[index];
    if (char === '\\' && index + 1 < line.length) {
      out += line.slice(index, index + 2);
      index += 2;
      continue;
    }
    if (char !== '`') {
      out += char;
      index += 1;
      continue;
    }
    let run = 0;
    while (line[index + run] === '`') run += 1;
    const end = findCodeSpanEnd(line, index + run, run);
    if (end < 0) {
      out += line.slice(index, index + run);
      index += run;
      continue;
    }
    out += MASK.repeat(end + run - index);
    index = end + run;
  }
  return out;
}

function maskCode(markdown: string): string {
  let fence: FenceOpen | null = null;
  return markdown
    .split('\n')
    .map((line) => {
      if (fence) {
        if (closesFence(line, fence)) fence = null;
        return MASK.repeat(line.length);
      }
      const open = parseFenceOpen(line);
      if (open) {
        fence = open;
        return MASK.repeat(line.length);
      }
      return maskInlineCode(line);
    })
    .join('\n');
}

function isEscaped(text: string, index: number): boolean {
  let slashes = 0;
  while (index - slashes - 1 >= 0 && text[index - slashes - 1] === '\\') slashes += 1;
  return slashes % 2 === 1;
}

function nextDollar(text: string, from: number): number {
  let index = text.indexOf('$', from);
  while (index >= 0 && isEscaped(text, index)) index = text.indexOf('$', index + 1);
  return index;
}

function closerFor(masked: string, open: number): number {
  const before = masked[open - 1];
  if (before !== undefined && ALNUM.test(before)) return -1;
  const first = masked[open + 1];
  if (first === undefined || SPACE.test(first)) return -1;

  const close = nextDollar(masked, open + 1);
  if (close < 0 || masked[close + 1] === '$') return -1;
  if (SPACE.test(masked[close - 1])) return -1;
  const after = masked[close + 1];
  if (after !== undefined && DIGIT.test(after)) return -1;
  if (BODY_VETO.test(masked.slice(open + 1, close))) return -1;
  return close;
}

function displayBody(masked: string): string | null {
  const indent = masked.length - masked.trimStart().length;
  if (indent > MAX_FENCE_INDENT) return null;
  const trimmed = masked.trim();
  if (!trimmed.startsWith('$$') || !trimmed.endsWith('$$')) return null;
  const body = trimmed.slice(2, -2).trim();
  if (!body || body.includes('$') || body.includes(MASK)) return null;
  return body;
}

const FENCE_ONLY = /^\$\$+$/;

export function promoteDisplayMath(markdown: string): string {
  if (!markdown.includes('$$')) return markdown;
  const lines = markdown.split('\n');
  const masked = maskCode(markdown).split('\n');
  let inFence = false;
  let changed = false;

  const out = lines.map((line, index) => {
    const probe = masked[index];
    const trimmed = probe.trim();

    if (inFence) {
      if (FENCE_ONLY.test(trimmed)) inFence = false;
      return line;
    }

    const body = displayBody(probe);
    if (body === null) {
      if (trimmed.startsWith('$$')) inFence = true;
      return line;
    }

    changed = true;
    const indent = line.slice(0, line.length - line.trimStart().length);
    const source = line.trim().slice(2, -2).trim();
    return `${indent}$$\n${indent}${source}\n${indent}$$`;
  });

  return changed ? out.join('\n') : markdown;
}

export interface TextSpan {
  start: number;
  end: number;
}

export function codeSpans(markdown: string): TextSpan[] {
  const masked = maskCode(markdown);
  const spans: TextSpan[] = [];
  let start = -1;
  for (let i = 0; i <= masked.length; i++) {
    const isCode = i < masked.length && masked[i] === MASK && markdown[i] !== MASK;
    if (isCode && start < 0) start = i;
    if (!isCode && start >= 0) {
      spans.push({ start, end: i });
      start = -1;
    }
  }
  return spans;
}

export function mathSpans(markdown: string): TextSpan[] {
  if (!markdown.includes('$')) return [];
  const masked = maskCode(markdown);
  const spans: TextSpan[] = [];
  let index = 0;
  while (index < masked.length) {
    const open = nextDollar(masked, index);
    if (open < 0) break;
    if (masked[open + 1] === '$') {
      const end = masked.indexOf('$$', open + 2);
      if (end < 0) {
        index = open + 2;
        continue;
      }
      if (!masked.slice(open + 2, end).includes(MASK) && masked.slice(open + 2, end).trim()) {
        spans.push({ start: open, end: end + 2 });
      }
      index = end + 2;
      continue;
    }
    const close = closerFor(masked, open);
    if (close < 0) {
      index = open + 1;
      continue;
    }
    spans.push({ start: open, end: close + 1 });
    index = close + 1;
  }
  return spans;
}

export function promoteInlineMath(markdown: string): string {
  if (!markdown.includes('$')) return markdown;
  const masked = maskCode(markdown);
  let out = '';
  let copied = 0;
  let index = 0;

  while (index < masked.length) {
    const open = nextDollar(masked, index);
    if (open < 0) break;

    if (masked[open + 1] === '$') {
      const end = masked.indexOf('$$', open + 2);
      index = end < 0 ? open + 2 : end + 2;
      continue;
    }

    const close = closerFor(masked, open);
    if (close < 0) {
      index = open + 1;
      continue;
    }

    out += `${markdown.slice(copied, open)}$$${markdown.slice(open + 1, close)}$$`;
    copied = close + 1;
    index = close + 1;
  }

  return copied === 0 ? markdown : out + markdown.slice(copied);
}
