import { arr, num, obj, str, type Json } from './jsonPick';

/*
 * The words of a Tumblr post's content blocks (its Neue Post Format, the same in a post, in each
 * entry of a reblog chain and in a reply). Text arrives as plain characters, never HTML: its links
 * are ranges beside it.
 */

/** One web address, with Tumblr's own redirects opened; "" for anything that is not http(s). */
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

/** A text block's links in order; a link cut in two by other formatting is one again. */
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

/** A linked range as text: its words and where they lead, or the address alone when the words are one. */
function linkText(words: string, url: string): string {
  const shown = words.trim();
  const bare = (value: string): string => value.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');
  const isAddress = !shown || (/^[^\s.]+\.\S+$/.test(shown) && bare(url).startsWith(bare(shown).replace(/(?:…|\.\.\.)$/, '')));
  return isAddress ? url : `${shown} (${url})`;
}

/** A text block's words with its links opened out. Ranges count code points, not UTF-16 units. */
function textOf(block: Json): string {
  const chars = Array.from(str(block.text));
  let out = '';
  let at = 0;
  for (const { start, end, url } of linkRanges(block, chars.length)) {
    const words = chars.slice(start, end).join('');
    const trailing = /\s*$/.exec(words)?.[0] ?? '';
    out += chars.slice(at, start).join('') + linkText(words, url) + trailing;
    at = end;
    // A word straight after would join the address; a sentence's own comma or stop does not.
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

/** A block that is no text: the words that name it and its address; "" for a picture or a Tumblr video. */
function otherText(block: Json): string {
  switch (block.type) {
    case 'link':
      return [...new Set([str(block.title).trim(), str(block.description).trim(), tumblrWebLink(block.url)])].filter(Boolean).join('\n');
    case 'poll':
      return pollText(block);
    case 'video':
      return block.provider === 'tumblr' ? '' : tumblrWebLink(block.url) || tumblrWebLink(block.embedUrl);
    case 'audio':
      // A chat takes no sound from a post: what it is, and where to hear it.
      return [[str(block.artist), str(block.title), str(block.album)].filter(Boolean).join(' - '), tumblrWebLink(block.url) || tumblrWebLink(obj(block.media)?.url)]
        .filter(Boolean).join('\n');
    default:
      return '';
  }
}

const LIST_SUBTYPES = new Set(['ordered-list-item', 'unordered-list-item']);

/** Whether two blocks read as one run: items of one list, lines of one conversation. */
function sameRun(previous: Json | undefined, block: Json): boolean {
  if (!previous || previous.type !== 'text' || block.type !== 'text') return false;
  const [a, b] = [str(previous.subtype), str(block.subtype)];
  return (LIST_SUBTYPES.has(a) && LIST_SUBTYPES.has(b)) || (a === 'chat' && b === 'chat');
}

/** The blocks as text, a blank line apart, lists and conversations kept together. */
export function tumblrBlocksText(blocks: readonly Json[]): string {
  let out = '';
  /** The last number of each list still open, by its depth: a list inside one does not restart it. */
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

/** Someone else's words in a post: "> name: text", without the name where the site gives none. */
export function tumblrQuote(name: string, text: string): string {
  return text ? quoteLines(`${name ? `${name}: ` : ''}${text}`) : '';
}
