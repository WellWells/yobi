import { MEMORY_CURATE_NOTE_MAX_CHARS } from '../../shared/memoryCurate';
import { cleanMemoryText } from '../../shared/userMemory';

export type MemoryOp =
  | { kind: 'add'; text: string; quote?: string }
  | { kind: 'update'; id: string; text: string }
  | { kind: 'forget'; id: string }
  | { kind: 'review'; text: string };

export interface ParsedMemoryReply {
  cleaned: string;
  ops: MemoryOp[];
}

export const MEMORY_LINE_SYNTAX = 'memory_add: [short sentence, close to the user\'s words] | from: "[the user\'s exact words it comes from]" / memory_update: [id] = [new sentence] / memory_forget: [id]';
export const MEMORY_REVIEW_SYNTAX = 'memory_review: [what to tidy]';

export const FENCE_RE = /^\s*(```|~~~)/;
const KEY_RE = /^memory\\?_(add|update|forget|review)\s*[:：]\s*(.*)$/i;
const ID_RE = /\bm\d+\b/gi;
const FROM_RE = /\s*(?:[|｜]\s*|\(\s*)(?:from|source|user said)\s*[:：]\s*(.+?)\s*\)?\s*$/i;
const QUOTE_MARKS_RE = /^["“”'‘’「」『』]+|["“”'‘’「」『』]+$/g;
const UPDATE_RE = /^\[?(m\d+)\]?\s*(?:=|＝|->|→|:|：)\s*(.+)$/i;
export const RULE_RE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;

export function normalizeLine(line: string): string {
  return line
    .trim()
    .replace(/\*\*|__/g, '')
    .replace(/`/g, '')
    .replace(/^(?:[-*+•>]\s*)+/, '')
    .trim();
}

const LISTED_PREFIX_RE = /^(?:\[m\d+\]\s*)?(?:\(\d{4}-\d{2}-\d{2}\)\s*)?(?=\S)/i;

function sentence(raw: string): string {
  const text = cleanMemoryText(raw).replace(LISTED_PREFIX_RE, '');
  return /^\[[^[\]]*\]$/.test(text) ? cleanMemoryText(text.slice(1, -1)) : text;
}

function parseLine(line: string): MemoryOp[] | null {
  const match = KEY_RE.exec(normalizeLine(line));
  if (!match) return null;
  const kind = match[1].toLowerCase();
  const rest = match[2].trim();
  if (kind === 'add') {
    const from = FROM_RE.exec(rest);
    const text = sentence(from ? rest.slice(0, from.index) : rest);
    if (!text) return [];
    const quote = from ? from[1].replace(QUOTE_MARKS_RE, '').trim() : '';
    return [quote ? { kind: 'add', text, quote } : { kind: 'add', text }];
  }
  if (kind === 'update') {
    const update = UPDATE_RE.exec(rest);
    if (!update) return [];
    const from = FROM_RE.exec(update[2]);
    const text = sentence(from ? update[2].slice(0, from.index) : update[2]);
    return text ? [{ kind: 'update', id: update[1].toLowerCase(), text }] : [];
  }
  if (kind === 'review') return [{ kind: 'review', text: sentence(rest).slice(0, MEMORY_CURATE_NOTE_MAX_CHARS) }];
  return [...new Set((rest.match(ID_RE) ?? []).map((id) => id.toLowerCase()))]
    .map((id) => ({ kind: 'forget' as const, id }));
}

export function isMemoryLine(line: string): boolean {
  return parseLine(line) !== null;
}

export function parseMemoryReply(reply: string): ParsedMemoryReply {
  const lines = (reply ?? '').split(/\r?\n/);
  const kept: string[] = [];
  const ops: MemoryOp[] = [];
  let removed = 0;
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (FENCE_RE.test(line)) {
      const fence = FENCE_RE.exec(line)?.[1] ?? '```';
      let close = index + 1;
      while (close < lines.length && !lines[close].trim().startsWith(fence)) close += 1;
      const body = lines.slice(index + 1, close);
      const filled = body.filter((entry) => entry.trim());
      if (filled.length > 0 && filled.every(isMemoryLine)) {
        for (const entry of filled) ops.push(...(parseLine(entry) ?? []));
        removed += filled.length;
      } else {
        kept.push(...lines.slice(index, Math.min(close + 1, lines.length)));
      }
      index = close + 1;
      continue;
    }
    const parsed = parseLine(line);
    if (parsed) {
      ops.push(...parsed);
      removed += 1;
    } else {
      kept.push(line);
    }
    index += 1;
  }
  if (removed === 0) return { cleaned: reply, ops };
  while (kept.length > 0 && (!kept[kept.length - 1].trim() || RULE_RE.test(kept[kept.length - 1]))) kept.pop();
  const cleaned = kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { cleaned, ops };
}
