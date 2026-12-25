import { isDrawn, numberedParagraphs, type ArticleLine } from '../lawArticle';
import { isReadTime } from './readTime';

export interface LawQuery {
  k: 'law';
  p: string;
  m: string;
  n: string;
}

export interface LawSource {
  p: string;
  n: string;
  m: string;
  u: string;
  x?: 1;
  o?: string[];
}

export interface LawArticle {
  l: number;
  n: string;
  c: string;
  b: string;
  f?: string;
  g?: string;
  j?: number[];
  v?: 1;
}

export interface LawWidget {
  k: 'law';
  v: 1;
  r: number;
  l: LawSource[];
  a: LawArticle[];
  o?: number;
}

export interface LawView { i: number; h?: number[] }

export const LAW_ARTICLES_MAX = 20;
const VISITED_MAX = 12;
const ARTICLES_HELD = 120;
const BODY_MAX = 30_000;
export const NAMES_MAX = 40;

const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const articleNo = (v: unknown): v is string => typeof v === 'string' && /^\d{1,4}(?:-\d{1,3})?$/.test(v);
const lawCode = (v: unknown): v is string => typeof v === 'string' && /^[A-Z]\d{7}$/.test(v);
const amended = (v: unknown): v is string => typeof v === 'string' && /^\d{8}$/.test(v);

export function readLawQuery(raw: unknown): LawQuery | null {
  const { k, p, m, n } = (raw ?? {}) as Record<string, unknown>;
  return k === 'law' && lawCode(p) && amended(m) && articleNo(n) ? { k, p, m, n } : null;
}

function readSource(raw: unknown): LawSource | null {
  const { p, n, m, u, x, o } = (raw ?? {}) as Record<string, unknown>;
  if (!lawCode(p) || !text(n, 120) || !n || !amended(m) || typeof u !== 'string' || !/^(?:\d{4}-\d{2}-\d{2})?$/.test(u) || (x !== undefined && x !== 1)) return null;
  if (o !== undefined && !(Array.isArray(o) && o.length <= NAMES_MAX && o.every((one) => text(one, 120)))) return null;
  return { p, n, m, u, ...(x ? { x } : {}), ...(o ? { o: [...o as string[]] } : {}) };
}

function readArticle(raw: unknown, laws: number): LawArticle | null {
  const { l, n, c, b, f, g, j, v } = (raw ?? {}) as Record<string, unknown>;
  if (!Number.isInteger(l) || (l as number) < 0 || (l as number) >= laws || !articleNo(n) || !text(c, 200) || !text(b, BODY_MAX) || !b.trim()) return null;
  if (![f, g].every((one) => one === undefined || articleNo(one)) || (v !== undefined && v !== 1)) return null;
  if (j !== undefined && !(Array.isArray(j) && j.length <= 40 && j.every((one) => Number.isInteger(one) && one > 0))) return null;
  return {
    l: l as number, n, c, b, ...(f !== undefined ? { f: f as string } : {}), ...(g !== undefined ? { g: g as string } : {}),
    ...(j ? { j: [...j as number[]] } : {}), ...(v ? { v } : {}),
  };
}

export function readLaw(raw: unknown): LawWidget | null {
  const { k, v, r, l, a, o } = (raw ?? {}) as Record<string, unknown>;
  if (k !== 'law' || v !== 1 || !isReadTime(r) || !Array.isArray(l) || !Array.isArray(a)) return null;
  if (l.length === 0 || l.length > ARTICLES_HELD || a.length === 0 || a.length > LAW_ARTICLES_MAX + VISITED_MAX) return null;
  const laws = l.map(readSource);
  const articles = a.map((one) => readArticle(one, l.length));
  if (laws.includes(null) || articles.includes(null) || (o !== undefined && !(Number.isInteger(o) && (o as number) > 0 && (o as number) < 1_000))) return null;
  return { k, v, r, l: laws as LawSource[], a: articles as LawArticle[], ...(o !== undefined ? { o: o as number } : {}) };
}

const sameArticle = (one: LawArticle, oneOf: LawWidget, other: LawArticle, otherOf: LawWidget): boolean => (
  one.n === other.n && oneOf.l[one.l].p === otherOf.l[other.l].p && oneOf.l[one.l].m === otherOf.l[other.l].m
);

function withArticles(held: LawWidget, more: LawWidget, mark: Partial<LawArticle> = {}): LawWidget {
  const l = [...held.l];
  const a = [...held.a];
  for (const one of more.a) {
    if (held.a.some((other) => sameArticle(other, held, one, more))) continue;
    const law = more.l[one.l];
    let at = l.findIndex(({ p, m }) => p === law.p && m === law.m);
    if (at < 0) at = l.push(law) - 1;
    a.push({ ...one, l: at, ...mark });
  }
  return { ...held, l, a };
}

export function joinLaws(held: LawWidget, read: LawWidget): LawWidget {
  const joined = withArticles(held, read);
  return { ...joined, r: read.r, a: joined.a.slice(-ARTICLES_HELD) };
}

export function lawWith(widget: LawWidget, articles: readonly LawArticle[]): LawWidget {
  const used = widget.l.filter((_, at) => articles.some(({ l }) => l === at));
  return { ...widget, l: used, a: articles.map((one) => ({ ...one, l: used.indexOf(widget.l[one.l]) })) };
}

export const lawQueryOf = (widget: LawWidget, { l }: LawArticle, n: string): LawQuery => ({ k: 'law', p: widget.l[l].p, m: widget.l[l].m, n });

export function heldArticle(widget: LawWidget, { l }: LawArticle, n: string): number {
  return widget.a.findIndex((one) => one.l === l && one.n === n);
}

export function lawGoTo(view: LawView, i: number): LawView {
  return i === view.i ? view : { i, h: [...(view.h ?? []), view.i].slice(-VISITED_MAX) };
}

export function lawGoBack(view: LawView): LawView {
  const h = view.h ?? [];
  return h.length === 0 ? view : { i: h[h.length - 1], ...(h.length > 1 ? { h: h.slice(0, -1) } : {}) };
}

export function lawWithRead(widget: LawWidget, view: LawView, read: LawWidget): { widget: LawWidget; view: LawView } {
  const joined = withArticles(widget, read, { v: 1 });
  const opened = joined.a.findIndex((one) => sameArticle(one, joined, read.a[0], read));
  const next = lawGoTo(view, opened);
  const visited = joined.a.flatMap(({ v }, i) => (v ? [i] : []));
  if (visited.length <= VISITED_MAX) return { widget: joined, view: next };
  const gone = visited.find((i) => i !== opened && i !== view.i)!;
  const moved = (i: number): number => (i > gone ? i - 1 : i);
  const h = (next.h ?? []).filter((i) => i !== gone).map(moved);
  return { widget: { ...joined, a: joined.a.filter((_, i) => i !== gone) }, view: { i: moved(next.i), ...(h.length > 0 ? { h } : {}) } };
}

export const defaultLawView = (): LawView => ({ i: 0 });

export function readLawView(raw: unknown, widget: LawWidget): LawView {
  const { i, h } = (raw ?? {}) as Record<string, unknown>;
  const at = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < widget.a.length;
  if (!at(i)) return defaultLawView();
  return { i, ...(Array.isArray(h) && h.length > 0 && h.length <= VISITED_MAX && h.every(at) ? { h: [...h as number[]] } : {}) };
}

const OPENS_WITH = 700;

export interface ArticleText {
  lines: ArticleLine[];
  numbered: boolean;
  opens: number;
}

export function inBlocks(lines: readonly ArticleLine[]): ArticleLine[][] {
  const blocks: ArticleLine[][] = [];
  for (const line of lines) {
    const last = blocks.at(-1);
    if (last && isDrawn(line.text) && isDrawn(last[0].text)) last.push(line);
    else blocks.push([line]);
  }
  return blocks;
}

export function articleText({ b, j = [] }: LawArticle): ArticleText {
  const lines = numberedParagraphs(b);
  let opens = lines.length;
  if (b.length > OPENS_WITH) {
    let length = 0;
    const enough = lines.findIndex(({ text: line }) => (length += line.length) > OPENS_WITH * 0.7) + 1;
    const named = lines.reduce((last, { paragraph }, i) => (j.includes(paragraph) ? i + 1 : last), 0);
    opens = Math.max(enough, named, 1);
    while (opens < lines.length && isDrawn(lines[opens].text)) opens += 1;
  }
  return {
    lines, opens: lines.length - opens < 2 ? lines.length : opens,
    numbered: (lines.at(-1)?.paragraph ?? 0) > 1 && !lines.some(({ text: line }) => /^第[一二三四五六七八九十]+類/.test(line)),
  };
}
