import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkCjkFriendly from 'remark-cjk-friendly/parseOnly';
import type { Nodes, Root, RootContent } from 'mdast';
import { isMermaidLanguage } from '../../../shared/mermaidFences';

export type BlockKind = 'paragraph' | 'heading' | 'list' | 'table' | 'code' | 'math' | 'blockquote'
  | 'html' | 'thematicBreak' | 'definition' | 'other'
  | 'locked';

export interface MarkdownBlock {
  start: number;
  end: number;
  kind: BlockKind;
}

export interface SourceRange {
  start: number;
  end: number;
}

export interface SelectionHint {
  context?: string;
  before?: number;
}

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkCjkFriendly).use(remarkMath, { singleDollarTextMath: false });

function parse(source: string): Root {
  return parser.parse(source) as Root;
}

function startOf(node: Nodes): number {
  return node.position?.start.offset ?? -1;
}

function endOf(node: Nodes): number {
  return node.position?.end.offset ?? -1;
}

function kindOf(node: RootContent): BlockKind {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
    case 'list':
    case 'table':
    case 'code':
    case 'math':
    case 'blockquote':
    case 'html':
    case 'thematicBreak':
      return node.type;
    case 'definition':
    case 'footnoteDefinition':
      return 'definition';
    default:
      return 'other';
  }
}

const DETAILS_OPEN = /^<details>/i;
const DETAILS_CLOSE = /<\/details>/gi;

function detailsDepthChange(value: string): number {
  const opens = (value.match(/<details>/gi) ?? []).length;
  const closes = (value.match(DETAILS_CLOSE) ?? []).length;
  return opens - closes;
}

export function splitMarkdownBlocks(source: string): MarkdownBlock[] {
  const nodes = parse(source).children.filter((node) => startOf(node) >= 0 && endOf(node) >= 0);
  const blocks: MarkdownBlock[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.type === 'html' && DETAILS_OPEN.test(node.value.trim())) {
      let depth = detailsDepthChange(node.value);
      let last = i;
      while (depth > 0 && last + 1 < nodes.length) {
        last++;
        const next = nodes[last];
        if (next.type === 'html') depth += detailsDepthChange(next.value);
      }
      if (depth <= 0 && last > i) {
        blocks.push({ start: startOf(node), end: endOf(nodes[last]), kind: 'html' });
        i = last;
        continue;
      }
    }
    blocks.push({ start: startOf(node), end: endOf(node), kind: kindOf(node) });
  }
  return blocks;
}

export function definitionsSource(source: string, blocks: readonly MarkdownBlock[]): string {
  return blocks
    .filter((block) => block.kind === 'definition')
    .map((block) => source.slice(block.start, block.end))
    .join('\n\n');
}

export function blockIndexAt(blocks: readonly MarkdownBlock[], offset: number): number {
  let found = -1;
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].start > offset) break;
    found = i;
  }
  return found;
}

export interface Skeleton {
  chars: string;
  offsets: number[];
}

const WHITESPACE = /\s/;
const ESCAPABLE = /[!-/:-@[-`{-~]/;
const TAG_ONLY = /^(?:<\/?[a-z][a-z0-9-]*(?:\s[^>]*)?\/?>|<!--[\s\S]*-->)$/i;
const FENCE_OPEN = /^(?:`{3,}|~{3,})/;
const MATH_FENCE = /^(?:math|latex|tex)$/i;

function alignValue(source: string, value: string, from: number, to: number, skeleton: Skeleton): void {
  let cursor = from;
  for (const char of value) {
    if (WHITESPACE.test(char)) continue;
    const at = source.indexOf(char, cursor);
    const found = at >= 0 && at + char.length <= to;
    for (let unit = 0; unit < char.length; unit++) {
      skeleton.chars += char[unit];
      skeleton.offsets.push(found ? at + unit : -1);
    }
    if (found) cursor = at + char.length;
  }
}

function buildSkeleton(source: string, root: Root): Skeleton {
  const skeleton: Skeleton = { chars: '', offsets: [] };
  const footnoteNumbers = new Map<string, number>();

  const walk = (node: Nodes): void => {
    const start = startOf(node);
    const end = endOf(node);
    switch (node.type) {
      case 'text':
        alignValue(source, node.value, start, end, skeleton);
        return;
      case 'inlineCode':
        alignValue(source, node.value, start, end, skeleton);
        return;
      case 'math':
      case 'inlineMath':
        return;
      case 'code': {
        if (isMermaidLanguage(node.lang ?? '') || MATH_FENCE.test(node.lang ?? '')) return;
        const slice = source.slice(start, end);
        const bodyFrom = FENCE_OPEN.test(slice) ? start + slice.indexOf('\n') + 1 : start;
        alignValue(source, node.value, bodyFrom, end, skeleton);
        return;
      }
      case 'html':
        if (!TAG_ONLY.test(node.value.trim())) alignValue(source, node.value, start, end, skeleton);
        return;
      case 'footnoteReference': {
        const key = node.identifier;
        const number = footnoteNumbers.get(key) ?? footnoteNumbers.size + 1;
        footnoteNumbers.set(key, number);
        for (const char of String(number)) {
          skeleton.chars += char;
          skeleton.offsets.push(start);
        }
        return;
      }
      default:
        if ('children' in node) for (const child of node.children) walk(child as Nodes);
    }
  };
  walk(root);
  return skeleton;
}

export function visibleSkeleton(source: string): Skeleton {
  return buildSkeleton(source, parse(source));
}

function occurrences(haystack: string, needle: string): number[] {
  const found: number[] = [];
  if (!needle) return found;
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) found.push(at);
  return found;
}

const INLINE_SPANS = new Set(['strong', 'emphasis', 'delete', 'link', 'linkReference', 'inlineCode', 'inlineMath', 'footnoteReference']);
const PAIRED_TAG = /^<(kbd|sub|sup|mark|u|ins|s)>$/i;

function pairedTagSpans(children: readonly Nodes[], spans: SourceRange[]): void {
  children.forEach((child, index) => {
    if (child.type !== 'html') return;
    const open = PAIRED_TAG.exec(child.value.trim());
    if (!open) return;
    const close = `</${open[1].toLowerCase()}>`;
    const match = children.slice(index + 1).find((next) => next.type === 'html' && next.value.trim().toLowerCase() === close);
    if (match) spans.push({ start: startOf(child), end: endOf(match) });
  });
}

function expandInline(root: Root, range: SourceRange): SourceRange {
  const spans: SourceRange[] = [];
  const collect = (node: Nodes): void => {
    if (INLINE_SPANS.has(node.type)) spans.push({ start: startOf(node), end: endOf(node) });
    if ('children' in node) {
      pairedTagSpans(node.children as Nodes[], spans);
      for (const child of node.children) collect(child as Nodes);
    }
  };
  collect(root);
  return widenToSpans(spans, range);
}

export function widenToSpans(spans: readonly SourceRange[], range: SourceRange): SourceRange {
  let { start, end } = range;
  let changed = true;
  while (changed) {
    changed = false;
    for (const span of spans) {
      const cutsStart = span.start < start && start < span.end && end > span.end;
      const cutsEnd = span.start < end && end < span.end && start < span.start;
      if (!cutsStart && !cutsEnd) continue;
      start = Math.min(start, span.start);
      end = Math.max(end, span.end);
      changed = true;
    }
  }
  return { start, end };
}

function pickCandidate(candidates: number[], skeleton: Skeleton, needleLength: number, hint: SelectionHint): number | null {
  let pool = candidates;
  const context = hint.context?.replace(/\s+/g, '') ?? '';
  if (pool.length > 1 && context.length >= needleLength) {
    const holders = occurrences(skeleton.chars, context);
    const inside = pool.filter((at) => holders.some((from) => from <= at && at + needleLength <= from + context.length));
    if (inside.length > 0) pool = inside;
  }
  if (pool.length === 1) return pool[0];
  const { before } = hint;
  if (typeof before !== 'number') return null;
  const ranked = [...pool].sort((a, b) => Math.abs(a - before) - Math.abs(b - before));
  const best = Math.abs(ranked[0] - before);
  const next = Math.abs(ranked[1] - before);
  if (best > BEFORE_TOLERANCE || best * 2 >= next) return null;
  return ranked[0];
}

const BEFORE_TOLERANCE = 8;
const ENTITY = /^&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/i;

export function locateSelection(source: string, selected: string, hint: SelectionHint = {}, shown?: Skeleton): SourceRange | null {
  const needle = selected.replace(/\s+/g, '');
  if (!needle) return null;
  const root = parse(source);
  const skeleton = shown ?? buildSkeleton(source, root);
  const candidates = occurrences(skeleton.chars, needle);
  if (candidates.length === 0) return null;
  const at = pickCandidate(candidates, skeleton, needle.length, hint);
  if (at === null) return null;
  const first = skeleton.offsets[at];
  const last = skeleton.offsets[at + needle.length - 1];
  if (first < 0 || last < 0) return null;
  for (let i = at; i < at + needle.length; i++) if (skeleton.offsets[i] < 0) return null;
  const start = first > 0 && source[first - 1] === '\\' && ESCAPABLE.test(source[first]) ? first - 1 : first;
  const entity = source[last] === '&' ? ENTITY.exec(source.slice(last)) : null;
  return expandInline(root, { start, end: entity ? last + entity[0].length : last + 1 });
}

export function expandToBlocks(blocks: readonly MarkdownBlock[], range: SourceRange): SourceRange {
  const first = blockIndexAt(blocks, range.start);
  const last = blockIndexAt(blocks, Math.max(range.start, range.end - 1));
  return {
    start: first >= 0 ? Math.min(range.start, blocks[first].start) : range.start,
    end: last >= 0 ? Math.max(range.end, blocks[last].end) : range.end,
  };
}

const BLOCK_LINE = /^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|>|\|.*\||`{3,}|~{3,}|\$\$)/;

export function isBlockLevelText(text: string): boolean {
  const body = text.trim();
  if (/\n\s*\n/.test(body)) return true;
  return body.split('\n').some((line) => BLOCK_LINE.test(line));
}

function coversWholeBlocks(source: string, blocks: readonly MarkdownBlock[], range: SourceRange): boolean {
  const grown = expandToBlocks(blocks, range);
  return source.slice(grown.start, range.start).trim() === '' && source.slice(range.end, grown.end).trim() === '';
}

const MARKER_ONLY = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+$/;
const INSIDE_LIST = /^(?:[ \t]+\S|[ \t]*(?:[-*+]|\d+[.)])[ \t])/;

function wholeListItems(source: string, range: SourceRange, body: string): { start: number; end: number; text: string } | null {
  const lineStart = source.lastIndexOf('\n', range.start - 1) + 1;
  if (!MARKER_ONLY.test(source.slice(lineStart, range.start))) return null;
  const lineEnd = source.indexOf('\n', range.end);
  if (source.slice(range.end, lineEnd < 0 ? source.length : lineEnd).trim()) return null;
  const [, ...below] = body.split('\n');
  if (!below.every((line) => INSIDE_LIST.test(line))) return null;
  return { start: range.start, end: range.end, text: body };
}

export function planReplace(source: string, range: SourceRange, text: string): { start: number; end: number; text: string } | null {
  const body = text.trim();
  const blocks = splitMarkdownBlocks(source);
  const first = blockIndexAt(blocks, range.start);
  const last = blockIndexAt(blocks, Math.max(range.start, range.end - 1));
  const block = blocks[first];
  const overItems = block?.kind === 'list' && body.includes('\n') && source.slice(range.start, range.end).includes('\n');
  if (!isBlockLevelText(body) && !overItems) return { start: range.start, end: range.end, text: body };
  if (coversWholeBlocks(source, blocks, range)) {
    const grown = expandToBlocks(blocks, range);
    return { start: grown.start, end: grown.end, text: body };
  }
  if (first < 0 || first !== last) return null;
  if (block.kind === 'list') return wholeListItems(source, range, body);
  if (block.kind !== 'paragraph' || range.start < block.start || range.end > block.end) return null;
  const before = source.slice(block.start, range.start).trimEnd();
  const after = source.slice(range.end, block.end).trimStart();
  return { start: block.start, end: block.end, text: [before, body, after].filter(Boolean).join('\n\n') };
}

export function applyRewrite(source: string, range: SourceRange, text: string, mode: 'replace' | 'insertBelow'): string | null {
  const body = text.trim();
  if (mode === 'replace') {
    const plan = planReplace(source, range, body);
    return plan ? `${source.slice(0, plan.start)}${plan.text}${source.slice(plan.end)}` : null;
  }
  const blocks = splitMarkdownBlocks(source);
  const index = blockIndexAt(blocks, Math.max(range.start, range.end - 1));
  const at = index >= 0 ? blocks[index].end : source.trimEnd().length;
  return `${source.slice(0, at)}\n\n${body}${source.slice(at)}`;
}
