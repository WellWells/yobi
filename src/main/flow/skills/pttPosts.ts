import { flagEmoji, pttRegionCode } from '../../../shared/linkSites/pttRegions';
import { formatPostTime, type PostCard } from '../../../shared/postCard';
import { escapePostMarkdown } from '../../../shared/xMedia';
import { decodeHtmlEntities } from '../../htmlEntities';
import { imagesIn, quotedLine, tidy, withoutImageLinks, type PttImage } from './pttImages';
import type { PushLine, UnreadPushes, XMedia, XPost } from './xPosts';

const MONTHS: Record<string, number> = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
};
const TAIPEI_OFFSET_MS = 8 * 3_600_000;
const DAY_MS = 86_400_000;
const SIGNATURE_MAX_LINES = 12;
const QUOTED_TAIL = /^(?:--\s*$|※ (?:發信站|文章網址|編輯)|[推噓→] ?[A-Za-z0-9]+ *:)/;

export interface PttArticle {
  author: string;
  nickname: string;
  board: string;
  title: string;
  createdAt: number;
  body: string;
  images: PttImage[];
  pushes: PushLine[];
  from: string;
  unread?: UnreadPushes;
}

function htmlText(html: string): string {
  return decodeHtmlEntities(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''));
}

function withoutRichContent(html: string): string {
  let out = '';
  let from = 0;
  for (;;) {
    const start = html.indexOf('<div class="richcontent"', from);
    if (start < 0) return out + html.slice(from);
    out += html.slice(from, start);
    let depth = 0;
    const tags = /<div\b|<\/div>/g;
    tags.lastIndex = start;
    let end = html.length;
    for (let tag = tags.exec(html); tag; tag = tags.exec(html)) {
      depth += tag[0] === '</div>' ? -1 : 1;
      if (depth === 0) {
        end = tag.index + tag[0].length;
        break;
      }
    }
    from = end;
  }
}

export function parsePttTime(value: string): number {
  const found = /^\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})\s+(\d{4})$/.exec(value.trim());
  const month = found ? MONTHS[found[1]] : undefined;
  if (!found || month === undefined) return 0;
  return Date.UTC(Number(found[6]), month, Number(found[2]), Number(found[3]), Number(found[4]), Number(found[5])) - TAIPEI_OFFSET_MS;
}

function taipeiYear(ms: number): number {
  return new Date(ms + TAIPEI_OFFSET_MS).getUTCFullYear();
}

function readMeta(html: string, from: number): { meta: Map<string, string>; end: number } {
  const meta = new Map<string, string>();
  const pairs = /<div class="article-metaline(?:-right)?"><span class="article-meta-tag">([\s\S]*?)<\/span><span class="article-meta-value">([\s\S]*?)<\/span><\/div>/g;
  pairs.lastIndex = from;
  let end = from;
  for (let pair = pairs.exec(html); pair; pair = pairs.exec(html)) {
    if (pair.index > end + 200 && meta.size > 0) break;
    meta.set(htmlText(pair[1]).trim(), htmlText(pair[2]).trim());
    end = pair.index + pair[0].length;
  }
  return { meta, end };
}

function bodyEnd(html: string, from: number): number {
  const marks = [/<span class="f2">※ (?:發信站|文章網址|編輯)/g, /<div class="push/g, /<div id="article-polling"/g];
  let end = html.length;
  for (const mark of marks) {
    mark.lastIndex = from;
    const found = mark.exec(html);
    if (found) end = Math.min(end, found.index);
  }
  return end;
}

function withoutSignature(text: string): string {
  let lines = text.split('\n');
  for (;;) {
    let mark = lines.length - 1;
    while (mark >= 0 && lines[mark].trim() !== '--') mark--;
    if (mark < 0 || lines.length - mark > SIGNATURE_MAX_LINES + 1) break;
    lines = lines.slice(0, mark);
  }
  return lines.join('\n');
}

function withoutQuotedTails(text: string): string {
  const kept: string[] = [];
  let cutDepth = 0;
  for (const line of text.split('\n')) {
    const { depth, words } = quotedLine(line);
    if (cutDepth > 0 && depth >= cutDepth) continue;
    cutDepth = 0;
    if (depth > 0 && QUOTED_TAIL.test(words.trimStart())) {
      cutDepth = depth;
      while (kept.length > 0 && isEmptyQuotedLine(kept[kept.length - 1])) kept.pop();
      continue;
    }
    kept.push(line);
  }
  return kept.join('\n');
}

function isEmptyQuotedLine(line: string): boolean {
  const { depth, words } = quotedLine(line);
  return depth > 0 && !words.trim();
}

export function cleanArticleText(text: string): string {
  return tidy(withoutQuotedTails(withoutSignature(text)));
}

export interface PushRow {
  tag: string;
  user: string;
  text: string;
  stamp: string;
}

export function datePushes(rows: readonly PushRow[], createdAt: number): PushLine[] {
  const out: PushLine[] = [];
  let year = createdAt ? taipeiYear(createdAt) : 0;
  let previous = createdAt;
  for (const row of rows) {
    if (!PUSH_TAGS.has(row.tag)) continue;
    const stamp = /(\d{2})\/(\d{2})(?:\s+(\d{2}):(\d{2}))?\s*$/.exec(row.stamp.trim());
    let at = 0;
    if (stamp && year) {
      const parts = [Number(stamp[1]) - 1, Number(stamp[2]), Number(stamp[3] ?? 0), Number(stamp[4] ?? 0)] as const;
      at = Date.UTC(year, ...parts) - TAIPEI_OFFSET_MS;
      if (at < previous - DAY_MS) {
        year += 1;
        at = Date.UTC(year, ...parts) - TAIPEI_OFFSET_MS;
      }
      previous = at;
    }
    out.push({ tag: row.tag as PushLine['tag'], user: row.user, text: row.text, at });
  }
  return out;
}

function spanText(html: string, name: string, until: RegExp | null = null): string {
  const start = new RegExp(`<span class="[^"]*\\b${name}\\b[^"]*">`).exec(html);
  if (!start) return '';
  const rest = html.slice(start.index + start[0].length);
  const stop = until ? until.exec(rest)?.index ?? rest.indexOf('</span>') : rest.indexOf('</span>');
  return htmlText(stop < 0 ? rest : rest.slice(0, stop));
}

const PUSH_TAGS = new Set(['推', '噓', '→']);

export function readPushes(html: string, createdAt: number): PushLine[] {
  const rows = [...html.matchAll(/<div class="push">([\s\S]*?)<\/div>/g)].map(([, inner]) => ({
    tag: spanText(inner, 'push-tag').trim(),
    user: spanText(inner, 'push-userid').trim(),
    text: spanText(inner, 'push-content', /<\/span>\s*<span class="push-ipdatetime"/).replace(/^:\s?/, '').trim(),
    stamp: spanText(inner, 'push-ipdatetime'),
  }));
  return datePushes(rows, createdAt);
}

export function readPostedFrom(html: string): string {
  const posted = /※ 發信站:[^\n<]*?來自: [\d.:a-fA-F]+ \(([^)\n<]+)\)/.exec(html);
  if (posted) return htmlText(posted[1]).trim();
  const edited = /※ 編輯: \S+ \([\d.:a-fA-F]+ ([^)\n<]+)\)/.exec(html);
  return edited ? htmlText(edited[1]).trim() : '';
}

function splitAuthor(value: string): { author: string; nickname: string } {
  const found = /^(\S+)(?:\s+\((.*)\))?$/.exec(value.trim());
  return found ? { author: found[1], nickname: (found[2] ?? '').trim() } : { author: value.trim(), nickname: '' };
}

export function readPttArticle(html: string): PttArticle | null {
  const open = /<div id="main-content"[^>]*>/.exec(html);
  if (!open) return null;
  const from = open.index + open[0].length;
  const { meta, end } = readMeta(html, from);
  const stop = bodyEnd(html, end);
  const text = cleanArticleText(htmlText(withoutRichContent(html.slice(end, stop))));
  const { author, nickname } = splitAuthor(meta.get('作者') ?? '');
  const createdAt = parsePttTime(meta.get('時間') ?? '');
  if (!author && !text) return null;
  return {
    author,
    nickname,
    board: meta.get('看板') ?? '',
    title: meta.get('標題') ?? '',
    createdAt,
    body: text,
    images: imagesIn(text),
    pushes: readPushes(html.slice(stop), createdAt),
    from: readPostedFrom(html.slice(stop)),
  };
}

export interface PushTally {
  push: number;
  boo: number;
  arrow: number;
}

export function tallyPushes(lines: readonly PushLine[]): PushTally {
  return {
    push: lines.filter((l) => l.tag === '推').length,
    boo: lines.filter((l) => l.tag === '噓').length,
    arrow: lines.filter((l) => l.tag === '→').length,
  };
}

export type Phrase = (key: string, vars: Record<string, string>) => string;

function photo(image: PttImage): XMedia {
  return { kind: 'photo', image: image.url, width: 0, height: 0, durationMs: 0, variants: [], ...(image.copies ? { copies: image.copies } : {}) };
}

export function pttHeading(card: PostCard, phrase: Phrase): string {
  const who = card.name ? phrase('ptt.author', { name: card.name, id: card.author }) : card.author;
  const flag = flagEmoji(pttRegionCode(card.from));
  const byline = [
    who,
    card.board ? phrase('ptt.board', { board: card.board }) : '',
    formatPostTime(card.at),
    [flag, card.from].filter(Boolean).join(' '),
  ].filter(Boolean).map(escapePostMarkdown).join(phrase('ptt.separator', {}));
  const tally = phrase('ptt.tally', { push: String(card.push), boo: String(card.boo), arrow: String(card.arrow) });
  return [card.title ? `**${escapePostMarkdown(card.title)}**` : '', byline, tally].filter(Boolean).join('\n');
}

export function pttPost(article: PttArticle, images: readonly PttImage[], id: string, link: string, phrase: Phrase): XPost {
  const tally = article.unread?.tally ?? tallyPushes(article.pushes);
  const pushCount = article.pushes.length + (article.unread?.count ?? 0);
  const card: PostCard = {
    title: article.title,
    board: article.board,
    author: article.author,
    name: article.nickname,
    at: article.createdAt,
    from: article.from,
    ...tally,
  };
  return {
    id,
    author: article.author,
    name: article.nickname,
    createdAt: article.createdAt,
    text: withoutImageLinks(article.body, images),
    heading: pttHeading(card, phrase),
    card,
    link,
    image: images[0]?.url ?? '',
    replyCount: pushCount,
    likeCount: tally.push,
    inReplyTo: '',
    isRepost: false,
    media: images.map(photo),
    quoteMedia: [],
  };
}
