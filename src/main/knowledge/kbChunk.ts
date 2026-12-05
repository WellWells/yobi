export interface KbChunk {
  ord: number;
  head: string;
  body: string;
}

export const CHUNK_TARGET_CHARS = 900;
const CHUNK_MAX_CHARS = 1_400;

const PAGE_MARKER = /^--- page (\d+) ---$/;
const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const SENTENCE_END = /(?<=[。！？!?；;])|(?<=\.)\s+/;

interface Block {
  text: string;
  page: number;
  headings: string[];
}

function blocks(text: string): Block[] {
  const out: Block[] = [];
  const headings: string[] = [];
  let page = 0;
  let lines: string[] = [];
  const flush = (): void => {
    const body = lines.join('\n').trim();
    lines = [];
    if (body) out.push({ text: body, page, headings: [...headings] });
  };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const pageMark = PAGE_MARKER.exec(line.trim());
    if (pageMark) {
      flush();
      page = Number(pageMark[1]);
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      if (lines.some((kept) => !HEADING.test(kept))) flush();
      const level = heading[1].length;
      headings.length = Math.min(headings.length, level - 1);
      headings[level - 1] = heading[2].slice(0, 80);
      for (let i = 0; i < headings.length; i++) if (headings[i] === undefined) headings[i] = '';
      lines.push(line);
      continue;
    }
    if (!line.trim()) {
      if (lines.some((kept) => !HEADING.test(kept))) flush();
      continue;
    }
    lines.push(line);
  }
  flush();
  return out;
}

function splitLong(text: string): string[] {
  if (text.length <= CHUNK_MAX_CHARS) return [text];
  const pieces: string[] = [];
  let current = '';
  for (const sentence of text.split(SENTENCE_END)) {
    if (current && current.length + sentence.length > CHUNK_TARGET_CHARS) {
      pieces.push(current);
      current = '';
    }
    current += sentence;
    while (current.length > CHUNK_MAX_CHARS) {
      pieces.push(current.slice(0, CHUNK_TARGET_CHARS));
      current = current.slice(CHUNK_TARGET_CHARS);
    }
  }
  if (current.trim()) pieces.push(current);
  return pieces.map((piece) => piece.trim()).filter(Boolean);
}

function headFor(title: string, block: Block, lastPage = block.page): string {
  const path = block.headings.filter(Boolean);
  const pages = !block.page ? '' : lastPage > block.page ? ` · p.${block.page}–${lastPage}` : ` · p.${block.page}`;
  return [title, ...path].join(' › ') + pages;
}

export function chunkDocument(title: string, text: string): KbChunk[] {
  const chunks: KbChunk[] = [];
  let body = '';
  let first: Block | null = null;
  let lastPage = 0;
  const push = (): void => {
    if (body.trim() && first) chunks.push({ ord: chunks.length, head: headFor(title, first, lastPage), body: body.trim() });
    body = '';
    first = null;
  };
  for (const block of blocks(text)) {
    if (body && first && headFor(title, block) !== headFor(title, first) && body.length >= CHUNK_TARGET_CHARS / 3) push();
    for (const piece of splitLong(block.text)) {
      if (body && body.length + piece.length > CHUNK_TARGET_CHARS) push();
      if (!first) first = block;
      lastPage = block.page;
      body = body ? `${body}\n\n${piece}` : piece;
    }
  }
  push();
  return chunks;
}
