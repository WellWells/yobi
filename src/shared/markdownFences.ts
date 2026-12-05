const FENCE_RE = /^(?:```|~~~)/;

export const MAX_FENCE_INDENT = 3;
const MIN_FENCE_LENGTH = 3;

export interface FenceOpen {
  marker: string;
  length: number;
  indent: number;
  info: string;
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

export function parseFenceOpen(line: string): FenceOpen | null {
  const indent = indentOf(line);
  if (indent > MAX_FENCE_INDENT) return null;
  const marker = line[indent];
  if (marker !== '`' && marker !== '~') return null;
  let length = 0;
  while (line[indent + length] === marker) length += 1;
  if (length < MIN_FENCE_LENGTH) return null;
  const info = line.slice(indent + length);
  if (marker === '`' && info.includes('`')) return null;
  return { marker, length, indent, info };
}

export function closesFence(line: string, open: Pick<FenceOpen, 'marker' | 'length'>): boolean {
  const indent = indentOf(line);
  if (indent > MAX_FENCE_INDENT) return false;
  let length = 0;
  while (line[indent + length] === open.marker) length += 1;
  if (length < open.length) return false;
  return line.slice(indent + length).trim() === '';
}

export function fencedLines(lines: string[]): boolean[] {
  const fenced = new Array<boolean>(lines.length).fill(false);
  let openerIndex = -1;
  for (let i = 0; i < lines.length; i++) {
    const isFence = FENCE_RE.test(lines[i].trim());
    if (openerIndex < 0) {
      if (isFence) {
        openerIndex = i;
        fenced[i] = true;
      }
      continue;
    }
    fenced[i] = true;
    if (isFence) openerIndex = -1;
  }
  if (openerIndex >= 0) {
    for (let i = openerIndex; i < lines.length; i++) fenced[i] = false;
  }
  return fenced;
}
