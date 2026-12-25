import { LAW_ALIASES, articleKey, articleOrder, datasetDate, foldLawText, lawUrl, parseArticleRef, parseArticleSpec, type ArticleSpecItem } from '../twLaw/lawText';
import type { LawIndex, LawRow } from '../twLaw/lawIndex';
import { itemCount, numberedParagraphs, paragraphCount } from '../../shared/lawArticle';

export interface StatuteArticle {
  law: string;
  article: string;
  url: string;
  body: string;
  chapter: string;
  dataDate: string;
  abolished: boolean;
}

export type LawLookup = { law: LawRow } | { candidates: string[] };

export function exactLaw(index: LawIndex, name: string): LawRow | undefined {
  const typed = name.normalize('NFKC').trim();
  const exact = index.lawsNamed(LAW_ALIASES[foldLawText(typed)] ?? LAW_ALIASES[typed] ?? typed);
  return exact.find((row) => !row.abolished) ?? exact[0];
}

export function resolveLaw(index: LawIndex, name: string): LawLookup {
  const law = exactLaw(index, name);
  return law ? { law } : { candidates: index.findLaws(name.normalize('NFKC').trim(), 5).map((row) => row.name) };
}

export { itemCount, numberedParagraphs, paragraphCount };

function articleOf(index: LawIndex, law: LawRow, row: { no: string; chapter: string; body: string }): StatuteArticle {
  return {
    law: law.name, article: row.no, url: lawUrl(law.pcode, row.no), body: row.body.trim(), chapter: row.chapter,
    dataDate: datasetDate(index.meta.updates[law.source] ?? ''), abolished: law.abolished,
  };
}

const isOne = ({ from, to }: ArticleSpecItem): boolean => articleOrder(from) === articleOrder(to);

const RANGE_COUNTED_MAX = 1_300;

export function articlesNotRead(spec: string, read: readonly string[]): string[] {
  const got = new Set(read);
  return [...new Set(parseArticleSpec(spec).items.flatMap(({ from, to }) => [
    articleKey(from),
    ...Array.from({ length: Math.min(RANGE_COUNTED_MAX, to.main - from.main) }, (_, i) => String(from.main + 1 + i)),
    articleKey(to),
  ]))].filter((no) => !got.has(no));
}

export function readArticles(
  index: LawIndex, law: LawRow, spec: string, limit = 6,
): { articles: StatuteArticle[]; unreadable: string[]; unread: string[]; absent: string[] } {
  const { items, unreadable } = parseArticleSpec(spec);
  const rows = items.length ? index.articles(law.id, items, limit) : [];
  const read = new Set(rows.map((row) => row.no));
  const all = index.articleList(law.id).map((row) => row.no);
  const absent = items.filter(isOne).map(({ from }) => articleKey(from)).filter((no) => !read.has(no) && !all.includes(no));
  const unread = rows.length < limit ? [] : all.filter((no) => {
    const ref = read.has(no) ? null : parseArticleRef(no);
    return ref && items.some((item) => articleOrder(ref) >= articleOrder(item.from) && articleOrder(ref) <= articleOrder(item.to));
  });
  return { articles: rows.map((row) => articleOf(index, law, row)), unreadable, unread, absent };
}

export function searchArticles(index: LawIndex, words: readonly string[], law?: LawRow, limit = 8): StatuteArticle[] {
  const terms = words.map((word) => word.trim()).filter(Boolean).slice(0, 5);
  if (!terms.length) return [];
  return index.search({ terms, includeOrders: true, includeAbolished: false, limit, ...(law ? { lawIds: [law.id] } : {}) })
    .flatMap((row) => {
      const owner = index.law(row.law);
      return owner ? [articleOf(index, owner, row)] : [];
    });
}

export function renderArticle(article: StatuteArticle): string {
  const rows = numberedParagraphs(article.body);
  const several = rows.filter((row) => !row.item).length > 1 || rows.some((row) => row.item);
  return rows.map((row) => {
    if (!several) return row.text;
    if (row.sub) return `${'  '.repeat(row.sub + 1)}${row.text}`;
    return row.item ? `  第${row.item}款：${row.text}` : `第${row.paragraph}項：${row.text}`;
  }).join('\n');
}

export interface StatuteMention {
  start: number;
  end: number;
  law: string;
  article: string;
  paragraph?: number;
  item?: number;
}

const NUMERAL = '[\\d０-９零〇一二兩三四五六七八九十百千]+';
const MENTION = new RegExp(
  `([\\p{Script=Han}]{2,24})\\s*第\\s*(${NUMERAL})\\s*條(?:\\s*之\\s*(${NUMERAL}))?` +
  `(?:\\s*第\\s*(${NUMERAL})\\s*項)?(?:\\s*第\\s*(${NUMERAL})\\s*款)?`, 'gu');

function numeral(text: string | undefined): number | undefined {
  if (!text) return undefined;
  const ref = parseArticleRef(text);
  return ref?.main;
}

export function statuteMentions(text: string): StatuteMention[] {
  const out: StatuteMention[] = [];
  for (const match of text.matchAll(MENTION)) {
    const ref = parseArticleRef(match[3] ? `${match[2]}之${match[3]}` : match[2]);
    if (!ref) continue;
    out.push({
      start: match.index, end: match.index + match[0].length, law: match[1], article: articleKey(ref),
      ...(numeral(match[4]) ? { paragraph: numeral(match[4]) } : {}),
      ...(numeral(match[5]) ? { item: numeral(match[5]) } : {}),
    });
  }
  return out;
}

export function lawNameTails(name: string): string[] {
  const letters = Array.from(name);
  return letters.map((_, at) => letters.slice(at).join('')).filter((tail) => Array.from(tail).length >= 2);
}
