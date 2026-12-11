import { FENCE_RE, RULE_RE, isMemoryLine, normalizeLine } from '../memory/memoryProtocol';
import { cleanRecap } from '../../shared/recap';

const RECAP_RE = /^recap\\?_line\s*[:：]\s*(.*)$/i;

export interface ExtractedRecap {
  recap: string | null;
  body: string;
}

function recapContent(line: string): string | null {
  const match = RECAP_RE.exec(normalizeLine(line));
  return match ? match[1] : null;
}

function isProtocolLine(line: string): boolean {
  return recapContent(line) !== null || isMemoryLine(line);
}

function unbracket(text: string): string {
  const trimmed = text.trim();
  return /^\[[^[\]]*\]$/.test(trimmed) ? trimmed.slice(1, -1) : trimmed;
}

interface FenceBlock {
  start: number;
  end: number;
}

function fenceBlocks(lines: readonly string[]): FenceBlock[] {
  const blocks: FenceBlock[] = [];
  let index = 0;
  while (index < lines.length) {
    const fence = FENCE_RE.exec(lines[index])?.[1];
    if (!fence) {
      index += 1;
      continue;
    }
    let close = index + 1;
    while (close < lines.length && !lines[close].trim().startsWith(fence)) close += 1;
    blocks.push({ start: index, end: close });
    index = close + 1;
  }
  return blocks;
}

interface ProtocolTail {
  start: number;
  recapIndexes: number[];
  emptiedFences: FenceBlock[];
  holdsProtocol: boolean;
}

function protocolTail(lines: readonly string[]): ProtocolTail {
  const blocks = fenceBlocks(lines);
  const blockAt = (index: number): FenceBlock | undefined =>
    blocks.find((block) => index >= block.start && index <= block.end);

  const recapIndexes: number[] = [];
  const emptiedFences: FenceBlock[] = [];
  let holdsProtocol = false;
  let index = lines.length - 1;
  while (index >= 0) {
    const block = blockAt(index);
    if (block) {
      if (block.end >= lines.length) break;
      const inner = lines.slice(block.start + 1, block.end)
        .map((line, offset) => ({ line, at: block.start + 1 + offset }))
        .filter(({ line }) => line.trim());
      if (inner.length === 0 || !inner.every(({ line }) => isProtocolLine(line))) break;
      const recaps = inner.filter(({ line }) => recapContent(line) !== null);
      recapIndexes.push(...recaps.map(({ at }) => at));
      if (recaps.length === inner.length) emptiedFences.push(block);
      holdsProtocol = true;
      index = block.start - 1;
      continue;
    }
    const line = lines[index];
    if (!line.trim() || RULE_RE.test(line) || isMemoryLine(line)) {
      if (isMemoryLine(line)) holdsProtocol = true;
      index -= 1;
      continue;
    }
    if (recapContent(line) === null) break;
    recapIndexes.push(index);
    holdsProtocol = true;
    index -= 1;
  }
  return { start: index + 1, recapIndexes, emptiedFences, holdsProtocol };
}

export function splitProtocolTail(reply: string): { body: string; tail: string } {
  const lines = (reply ?? '').split(/\r?\n/);
  const { start, holdsProtocol } = protocolTail(lines);
  if (!holdsProtocol || start === 0) return { body: reply, tail: '' };
  return { body: lines.slice(0, start).join('\n').trimEnd(), tail: lines.slice(start).join('\n').trim() };
}

export function extractRecapLine(reply: string): ExtractedRecap {
  const lines = (reply ?? '').split(/\r?\n/);
  const { recapIndexes, emptiedFences } = protocolTail(lines);

  if (recapIndexes.length === 0) return { recap: null, body: reply };

  const newest = Math.max(...recapIndexes);
  const recap = cleanRecap(unbracket(recapContent(lines[newest]) ?? '')) || null;
  const drop = new Set(recapIndexes);
  for (const fence of emptiedFences) {
    for (let at = fence.start; at <= fence.end; at += 1) drop.add(at);
  }
  const kept: string[] = [];
  let dropped = false;
  lines.forEach((line, at) => {
    if (drop.has(at)) {
      dropped = true;
      return;
    }
    const doubled = dropped && !line.trim() && kept.length > 0 && !kept[kept.length - 1].trim();
    dropped = false;
    if (!doubled) kept.push(line);
  });
  while (kept.length > 0 && (!kept[kept.length - 1].trim() || RULE_RE.test(kept[kept.length - 1]))) kept.pop();
  const body = kept.join('\n');
  if (!body.trim()) return { recap: null, body: reply };
  return { recap, body };
}
