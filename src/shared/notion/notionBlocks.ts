export type NotionBlockKind = 'text' | 'list' | 'code' | 'container' | 'locked' | 'empty';

export interface NotionBlock {
  text: string;
  kind: NotionBlockKind;
}

const CONTAINER_TAGS = new Set([
  'callout', 'details', 'toggle', 'quote', 'table', 'columns', 'column', 'tabs', 'tab',
  'synced_block', 'synced_block_reference', 'synced-block', 'synced-block-reference', 'meeting-notes',
  'p', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'todo', 'mail',
  'image', 'pdf', 'file', 'audio', 'video', 'bookmark', 'embed', 'equation', 'external_object_instance',
  'page', 'database', 'folder',
]);

const EDITABLE_CONTAINERS = new Set(['callout', 'details', 'toggle', 'quote']);

const LOCKED_TAG_RE = /<(?:table|columns|tabs|synced_block|synced_block_reference|synced-block|synced-block-reference|meeting-notes|page|database|image|audio|video|file|pdf|embed|bookmark|unknown|custom-block|table_of_contents|table-of-contents|external_object_instance|folder)(?=[\s>/])/;

const PIPE_DELIMITER_RE = /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/m;

const OPEN_TAG_RE = /^<([a-z][a-z0-9_-]*)(?=[\s>])[^\n]*>\s*$/;
const FENCE_RE = /^(\t*)(`{3,}|~{3,})/;
const LIST_RE = /^(?:[-*+] (?:\[[ xX]\] )?|\d+[.)] )/;
const PIPE_ROW_RE = /^\|/;
const EMPTY_RE = /^(?:<empty-block\/>|<p\s*\/>)$/;

function fenceOf(line: string): { indent: string; marker: string } | null {
  const match = FENCE_RE.exec(line.replace(/^ +/, ''));
  return match ? { indent: match[1] ?? '', marker: match[2] ?? '' } : null;
}

function closesFence(line: string, open: { indent: string; marker: string }): boolean {
  const trimmed = line.trim();
  const char = open.marker[0] ?? '`';
  return trimmed.length >= open.marker.length && [...trimmed].every((c) => c === char);
}

function endOfFence(lines: readonly string[], start: number, open: { indent: string; marker: string }): number {
  for (let i = start + 1; i < lines.length; i += 1) {
    if (closesFence(lines[i] ?? '', open)) return i + 1;
  }
  return lines.length;
}

function endOfContainer(lines: readonly string[], start: number, tag: string): number {
  const close = `</${tag}>`;
  let depth = 1;
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const fence = fenceOf(line);
    if (fence) {
      i = endOfFence(lines, i, fence) - 1;
      continue;
    }
    const trimmed = line.trim();
    if (trimmed === close) {
      depth -= 1;
      if (depth === 0) return i + 1;
      continue;
    }
    const open = OPEN_TAG_RE.exec(trimmed);
    if (open?.[1] === tag && !trimmed.includes(close) && !trimmed.endsWith('/>')) depth += 1;
  }
  return -1;
}

function endsInHardBreak(line: string): boolean {
  const trailing = /\\+$/.exec(line)?.[0].length ?? 0;
  return trailing % 2 === 1;
}

const BACKTICK_SPAN_RE = /(`+)[^`][\s\S]*?\1/g;

export function inlineCodeBalance(line: string): number {
  const text = line.replace(BACKTICK_SPAN_RE, '');
  return (text.match(/(?<!\\)<code>/g)?.length ?? 0) - (text.match(/(?<!\\)<\/code>/g)?.length ?? 0);
}

function endOfInlineCode(lines: readonly string[], at: number): number {
  let depth = inlineCodeBalance(lines[at] ?? '');
  if (depth <= 0) return at + 1;
  for (let i = at + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (!line.trim() || fenceOf(line)) return at + 1;
    depth += inlineCodeBalance(line);
    if (depth <= 0) return i + 1;
  }
  return at + 1;
}

function endOfLineBlock(lines: readonly string[], start: number): number {
  const first = lines[start] ?? '';
  let i = PIPE_ROW_RE.test(first) ? start + 1 : endOfInlineCode(lines, start);
  if (PIPE_ROW_RE.test(first)) {
    while (i < lines.length && PIPE_ROW_RE.test(lines[i] ?? '')) i += 1;
    return i;
  }
  const listItem = LIST_RE.test(first);
  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (!line.trim()) {
      let next = i;
      while (next < lines.length && !(lines[next] ?? '').trim()) next += 1;
      if (!listItem || i - 1 <= start || !/^[\t ]/.test(lines[next] ?? '')) break;
      i = next;
      continue;
    }
    const indented = line.startsWith('\t') || line.startsWith(' ');
    if (!indented && !endsInHardBreak(lines[i - 1] ?? '')) break;
    const fence = indented ? fenceOf(line) : null;
    i = fence ? endOfFence(lines, i, fence) : endOfInlineCode(lines, i);
  }
  return i;
}

function isClosedFence(text: string): boolean {
  const lines = text.split('\n');
  const open = fenceOf(lines[0] ?? '');
  return Boolean(open) && lines.length > 1 && closesFence(lines[lines.length - 1] ?? '', open!);
}

export function isPipeTable(text: string): boolean {
  return PIPE_ROW_RE.test(text) && PIPE_DELIMITER_RE.test(text);
}

export function isLockedNotionText(text: string): boolean {
  if (isClosedFence(text)) return false;
  return LOCKED_TAG_RE.test(text) || /^[\t ]*!\[/m.test(text) || PIPE_DELIMITER_RE.test(text);
}

function kindOf(text: string, tag: string | null): NotionBlockKind {
  const first = text.split('\n', 1)[0] ?? '';
  if (EMPTY_RE.test(first.trim()) && !text.includes('\n')) return 'empty';
  if (isClosedFence(text)) return 'code';
  if (isLockedNotionText(text)) return 'locked';
  if (tag && EDITABLE_CONTAINERS.has(tag)) return 'container';
  if (LIST_RE.test(first)) return 'list';
  return 'text';
}

export function splitNotionBlocks(raw: string): NotionBlock[] {
  return scanBlocks(raw.replace(/\r\n?/g, '\n')).map(({ text, kind }) => ({ text, kind }));
}

export interface NotionBlockRange extends NotionBlock {
  start: number;
  end: number;
}

export function notionBlockRanges(text: string): NotionBlockRange[] {
  return scanBlocks(text);
}

function scanBlocks(text: string): NotionBlockRange[] {
  const lines = text.split('\n');
  const offsets: number[] = [];
  let offset = 0;
  for (const line of lines) {
    offsets.push(offset);
    offset += line.length + 1;
  }
  const blocks: NotionBlockRange[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (!line.trim()) {
      i += 1;
      continue;
    }
    let end: number;
    let tag: string | null = null;
    const fence = fenceOf(line);
    const open = OPEN_TAG_RE.exec(line);
    const closingMath = line.trim() === '$$' ? lines.findIndex((candidate, at) => at > i && candidate.trim() === '$$') : -1;
    const containerEnd = open && CONTAINER_TAGS.has(open[1] ?? '') && !line.includes(`</${open[1]}>`) && !line.trimEnd().endsWith('/>')
      ? endOfContainer(lines, i, open[1] ?? '')
      : -1;
    if (fence) {
      end = endOfFence(lines, i, fence);
    } else if (closingMath > 0) {
      end = closingMath + 1;
    } else if (containerEnd > 0) {
      tag = open?.[1] ?? null;
      end = containerEnd;
    } else {
      end = endOfLineBlock(lines, i);
    }
    const blockText = lines.slice(i, end).join('\n');
    const start = offsets[i] ?? 0;
    blocks.push({ text: blockText, kind: kindOf(blockText, tag), start, end: start + blockText.length });
    i = end;
  }
  return blocks;
}

type ListType = 'bullet' | 'task' | 'ordered';

function listTypeOf(text: string): ListType | null {
  if (/^[-*+] \[[ xX]\] /.test(text)) return 'task';
  if (/^[-*+] /.test(text)) return 'bullet';
  if (/^\d+[.)] /.test(text)) return 'ordered';
  return null;
}

export function notionBlockSeparator(previous: string, next: string): string {
  const type = listTypeOf(previous);
  return type !== null && type === listTypeOf(next) ? '\n' : '\n\n';
}

export function joinNotionBlocks(blocks: readonly string[]): string {
  let out = '';
  blocks.forEach((block, index) => {
    if (index > 0) out += notionBlockSeparator(blocks[index - 1] ?? '', block);
    out += block;
  });
  return out;
}

export function spaceNotionBlocks(raw: string): string {
  return joinSpaced(splitNotionBlocks(raw));
}

export function joinSpaced(blocks: readonly NotionBlock[]): string {
  return joinNotionBlocks(blocks.map((block) => block.text));
}
