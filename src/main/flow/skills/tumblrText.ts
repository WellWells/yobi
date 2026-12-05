import { arr, num, obj, str, type Json } from './jsonPick';

export function tumblrWebLink(raw: unknown): string {
  let url: URL;
  try {
    url = new URL(str(raw).trim());
    if (url.hostname === 't.umblr.com' && url.pathname === '/redirect') url = new URL(url.searchParams.get('z') ?? '');
    if (url.hostname === 'href.li' && url.search.length > 1) url = new URL(url.search.slice(1) + url.hash);
  } catch {
    return '';
  }
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : '';
}

interface LinkRange {
  start: number;
  end: number;
  url: string;
}

function linkRanges(block: Json, length: number): LinkRange[] {
  const ranges = arr(block.formatting).flatMap((raw) => {
    const range = obj(raw);
    const start = num(range?.start);
    const end = Math.min(num(range?.end), length);
    const url = range?.type === 'link' ? tumblrWebLink(range.url) : '';
    return url && start >= 0 && start < end ? [{ start, end, url }] : [];
  }).sort((a, b) => a.start - b.start);
  const merged: LinkRange[] = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range.start <= last.end && range.url === last.url) last.end = Math.max(last.end, range.end);
    else if (!last || range.start >= last.end) merged.push({ ...range });
  }
  return merged;
}

function linkText(words: string, url: string): string {
  const shown = words.trim();
  const bare = (value: string): string => value.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');
  const isAddress = !shown || (/^[^\s.]+\.\S+$/.test(shown) && bare(url).startsWith(bare(shown).replace(/(?:…|\.\.\.)$/, '')));
  return isAddress ? url : `${shown} (${url})`;
}

function textOf(block: Json): string {
  const chars = Array.from(str(block.text));
  let out = '';
  let at = 0;
  for (const { start, end, url } of linkRanges(block, chars.length)) {
    const words = chars.slice(start, end).join('');
    const trailing = /\s*$/.exec(words)?.[0] ?? '';
    out += chars.slice(at, start).join('') + linkText(words, url) + trailing;
    at = end;
    if (!trailing && at < chars.length && !/^(?:\s|[.,;:!?](?:\s|$))/.test(chars.slice(at, at + 2).join(''))) out += ' ';
  }
  return (out + chars.slice(at).join('')).replace(/[ \t]+$/gm, '').trim();
}

function quoteLines(text: string): string {
  return text.split('\n').map((line) => `> ${line}`.trimEnd()).join('\n');
}

function pollText(block: Json): string {
  const answers = arr(block.answers).map((raw) => str(obj(raw)?.answerText).trim()).filter(Boolean);
  return [str(block.question).trim(), ...answers.map((answer) => `- ${answer}`)].filter(Boolean).join('\n');
}

function otherText(block: Json): string {
  switch (block.type) {
    case 'link':
      return [...new Set([str(block.title).trim(), str(block.description).trim(), tumblrWebLink(block.url)])].filter(Boolean).join('\n');
    case 'poll':
      return pollText(block);
    case 'video':
      return block.provider === 'tumblr' ? '' : tumblrWebLink(block.url) || tumblrWebLink(block.embedUrl);
    case 'audio':
      return [[str(block.artist), str(block.title), str(block.album)].filter(Boolean).join(' - '), tumblrWebLink(block.url) || tumblrWebLink(obj(block.media)?.url)]
        .filter(Boolean).join('\n');
    default:
      return '';
  }
}

const LIST_SUBTYPES = new Set(['ordered-list-item', 'unordered-list-item']);

function sameRun(previous: Json | undefined, block: Json): boolean {
  if (!previous || previous.type !== 'text' || block.type !== 'text') return false;
  const [a, b] = [str(previous.subtype), str(block.subtype)];
  return (LIST_SUBTYPES.has(a) && LIST_SUBTYPES.has(b)) || (a === 'chat' && b === 'chat');
}

export function tumblrBlocksText(blocks: readonly Json[]): string {
  let out = '';
  let items: number[] = [];
  let previous: Json | undefined;
  for (const block of blocks) {
    const subtype = block.type === 'text' ? str(block.subtype) : '';
    const words = block.type === 'text' ? textOf(block) : otherText(block);
    if (!words) continue;
    const level = LIST_SUBTYPES.has(subtype) ? Math.min(Math.max(Math.trunc(num(block.indentLevel)), 0), 6) : 0;
    const indent = '  '.repeat(level);
    const number = (items[level] ?? 0) + 1;
    items = subtype === 'ordered-list-item' ? [...items.slice(0, level), number] : subtype === 'unordered-list-item' ? items.slice(0, level) : [];
    const text = subtype === 'ordered-list-item' ? `${indent}${number}. ${words}`
      : subtype === 'unordered-list-item' ? `${indent}- ${words}`
        : subtype === 'quote' || subtype === 'indented' ? quoteLines(words)
          : words;
    out += `${out ? (sameRun(previous, block) ? '\n' : '\n\n') : ''}${text}`;
    previous = block;
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

export function tumblrQuote(name: string, text: string): string {
  return text ? quoteLines(`${name ? `${name}: ` : ''}${text}`) : '';
}
