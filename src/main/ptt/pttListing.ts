import { load } from 'cheerio';

export { pttKeywordHasOperator } from '../../shared/pttBoard';

const PTT_ORIGIN = 'https://www.ptt.cc';
const MAX_SCORE = 100;

export interface PttListing {
  title: string;
  link: string;
  board: string;
  author: string;
  score: number;
  postedAt: number;
}

export interface PttQuery {
  board: string;
  keyword?: string;
  minScore?: number;
  thread?: string;
  page?: number;
}

export function parseNrec(text: string): number {
  const value = text.trim();
  if (value === '') return 0;
  if (value === '爆') return MAX_SCORE;
  if (value === 'XX') return -MAX_SCORE;
  const boo = /^X([1-9])$/.exec(value);
  if (boo) return -Number(boo[1]) * 10;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function postedAtFromId(id: string): number | null {
  const match = /^[MG]\.(\d+)\.A\./.exec(id);
  return match ? Number(match[1]) * 1000 : null;
}

export function parsePttListPage(html: string, board: string): PttListing[] {
  const $ = load(html);
  const posts: PttListing[] = [];
  for (const el of $('div.r-ent, div.r-list-sep').toArray()) {
    if ($(el).hasClass('r-list-sep')) break;
    const row = $(el);
    const anchor = row.find('div.title a').first();
    const href = anchor.attr('href');
    if (!href) continue;
    const id = /\/([^/]+)\.html$/.exec(href)?.[1] ?? '';
    const postedAt = postedAtFromId(id);
    if (postedAt === null) continue;
    posts.push({
      title: anchor.text().replace(/\s+/g, ' ').trim(),
      link: new URL(href, PTT_ORIGIN).href,
      board,
      author: row.find('div.author').first().text().trim(),
      score: parseNrec(row.find('div.nrec').first().text()),
      postedAt,
    });
  }
  return posts;
}

export function previousIndexPage(html: string): number | null {
  const $ = load(html);
  for (const el of $('div.btn-group-paging a.btn').toArray()) {
    const link = $(el);
    if (!link.text().includes('上頁')) continue;
    const number = /\/index(\d+)\.html$/.exec(link.attr('href') ?? '')?.[1];
    return number ? Number(number) : null;
  }
  return null;
}

export function hasOlderPage(html: string): boolean | null {
  const $ = load(html);
  for (const el of $('div.btn-group-paging a.btn').toArray()) {
    const link = $(el);
    if (link.text().includes('上頁')) return !link.hasClass('disabled');
  }
  return null;
}

export function pttIndexPageUrl(board: string, n: number): string {
  return `${PTT_ORIGIN}/bbs/${encodeURIComponent(board)}/index${Math.trunc(n)}.html`;
}

export function pttSearchTerms(q: PttQuery): string {
  const thread = q.thread?.trim();
  if (thread) return `thread:${thread}`;
  const terms: string[] = [];
  const keyword = q.keyword?.trim();
  if (keyword) terms.push(keyword);
  const raw = q.minScore ?? 0;
  const score = Number.isFinite(raw) ? Math.trunc(raw) : 0;
  if (score !== 0) terms.push(`recommend:${Math.max(-MAX_SCORE, Math.min(MAX_SCORE, score))}`);
  return terms.join(' ');
}

export function meetsPttScore(q: PttQuery, score: number): boolean {
  if (q.thread?.trim()) return true;
  const raw = q.minScore ?? 0;
  const min = Number.isFinite(raw) ? Math.trunc(raw) : 0;
  return min <= 0 || score >= Math.min(min, MAX_SCORE);
}

export function pttListUrl(q: PttQuery): string {
  const base = `${PTT_ORIGIN}/bbs/${encodeURIComponent(q.board)}`;
  const terms = pttSearchTerms(q);
  if (terms === '') return `${base}/index.html`;
  const params = new URLSearchParams({ q: terms });
  const page = Math.trunc(q.page ?? 1);
  if (page > 1) params.set('page', String(page));
  return `${base}/search?${params.toString()}`;
}
