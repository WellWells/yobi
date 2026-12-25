const CN_DIGITS: Readonly<Record<string, number>> = {
  零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};
const CN_UNITS: Readonly<Record<string, number>> = { 十: 10, 百: 100, 千: 1_000 };

export function chineseNumber(text: string): number | null {
  if (!text || ![...text].every((ch) => ch in CN_DIGITS || ch in CN_UNITS)) return null;
  let total = 0;
  let digit = -1;
  for (const ch of text) {
    if (ch in CN_DIGITS) {
      digit = CN_DIGITS[ch];
      continue;
    }
    total += (digit < 0 ? 1 : digit) * CN_UNITS[ch];
    digit = -1;
  }
  return total + (digit < 0 ? 0 : digit);
}

export function foldLawText(text: string): string {
  return text.normalize('NFKC').replace(/台/g, '臺').replace(/\s+/g, '');
}

export interface ArticleRef {
  main: number;
  sub: number;
}

export function articleKey(ref: ArticleRef): string {
  return ref.sub > 0 ? `${ref.main}-${ref.sub}` : String(ref.main);
}

export function articleOrder(ref: ArticleRef): number {
  return ref.main * 1_000 + ref.sub;
}

function numberPart(text: string): number | null {
  if (/^\d+$/.test(text)) return Number(text);
  return chineseNumber(text);
}

export function parseArticleRef(text: string): ArticleRef | null {
  const cleaned = text.normalize('NFKC').replace(/\s+/g, '').replace(/^第/, '').replace(/[條条]/g, '').replace(/之/g, '-');
  const match = /^([\d零〇一二三四五六七八九兩十百千]+)(?:-([\d零〇一二三四五六七八九兩十百千]+))?$/.exec(cleaned);
  if (!match) return null;
  const main = numberPart(match[1]);
  const sub = match[2] === undefined ? 0 : numberPart(match[2]);
  if (main === null || sub === null || main <= 0) return null;
  return { main, sub };
}

export function lawUrl(pcode: string, article?: string): string {
  const base = 'https://law.moj.gov.tw/LawClass/';
  return article
    ? `${base}LawSingle.aspx?pcode=${encodeURIComponent(pcode)}&flno=${encodeURIComponent(article)}`
    : `${base}LawAll.aspx?pcode=${encodeURIComponent(pcode)}`;
}

export interface ArticleLine {
  paragraph: number;
  item?: number;
  sub?: 1 | 2;
  text: string;
}

const CLAUSE = /^([一二三四五六七八九十]+)、/;
const SUB = /^[（(][一二三四五六七八九十]+[)）]/;
const POINT = /^(?:[0-9０-９]+[.．、]|[（(][0-9０-９]+[)）])/;

export const isDrawn = (line: string): boolean => /[\u2501-\u2570\u2574-\u257f]|─{3}/.test(line);

function opensParagraph(text: string, above: string): boolean {
  if (/^(?:前|第)[^：，。]{0,6}項/.test(text)) return true;
  return /^[\u4e00-\u9fff]{2}[^：＝=]{13,}。$/.test(text) && !/^[甲乙丙丁戊己庚辛壬癸]、/.test(text) && /[。）)]$/.test(above);
}

export function numberedParagraphs(body: string): ArticleLine[] {
  const out: ArticleLine[] = [];
  const lines = body.split(/\r?\n/).map((raw) => (isDrawn(raw) ? raw.trimEnd() : raw.trim())).filter(Boolean);
  const numberOf = (text: string): number => chineseNumber(CLAUSE.exec(text)?.[1] ?? '') ?? 0;
  let paragraph = 0;
  let item = 0;
  let announced = false;
  for (const [at, text] of lines.entries()) {
    if (CLAUSE.test(text) && paragraph > 0) {
      item = numberOf(text);
      announced = /[：:]$/.test(text);
      out.push({ paragraph, item, text });
    } else if ((SUB.test(text) || POINT.test(text)) && paragraph > 0) {
      out.push({ paragraph, ...(item > 0 ? { item } : {}), sub: SUB.test(text) ? 1 : 2, text });
    } else if (paragraph > 0 && isDrawn(text)) {
      out.push({ paragraph, ...(item > 0 ? { item } : {}), sub: 1, text });
    } else if (item > 0 && numberOf(lines.slice(at + 1).find((line) => CLAUSE.test(line)) ?? '') === item + 1) {
      out.push({ paragraph, item, sub: 1, text });
    } else if (announced && !opensParagraph(text, lines[at - 1])) {
      out.push({ paragraph, item, sub: 1, text });
    } else {
      paragraph += 1;
      item = 0;
      announced = false;
      out.push({ paragraph, text });
    }
  }
  return out;
}

export function paragraphCount(body: string): number {
  return numberedParagraphs(body).reduce((max, row) => Math.max(max, row.paragraph), 0);
}

export function itemCount(body: string, paragraph: number): number {
  return numberedParagraphs(body).reduce((max, row) => (row.paragraph === paragraph ? Math.max(max, row.item ?? 0) : max), 0);
}

const NUMERAL = '[\\d零〇一二兩三四五六七八九十百千]+';
const MENTION = new RegExp(`第\\s*(${NUMERAL})\\s*條(?:\\s*之\\s*(${NUMERAL}))?`, 'gu');
const NOT_A_SUB_NUMBER = /^[部定般切個種類]/u;
const SAME_LAW = new RegExp(`^(?:第\\s*${NUMERAL}\\s*[項款目]|之\\s*${NUMERAL}|前段|中段|後段|但書|本文|[、，及或與至和暨\\s])*$`, 'u');
const KINDS = '施行法|條例|細則|規則|辦法|準則|標準|通則|規程|章程|公約|規約|協定|條約|要點|綱要|法';
const LAW_WORD = new RegExp(`(?:${KINDS}|法律|命令|罪章)$`, 'u');
const STATUTE_NAMED = /(?<![本方違不合非依司立辦同])法(?![律院人定官令規庭理治制務學益警醫條])|(?<!本)條例/u;

export function endsWithLaw(text: string, name: string, longer: readonly string[] = []): boolean {
  return text.endsWith(name) && !longer.some((one) => text.endsWith(one));
}

export interface ArticleLink { start: number; end: number; article: string }

export function articleLinks(line: string, law: string, longer: readonly string[] = []): ArticleLink[] {
  const kind = new RegExp(`(?:${KINDS})$`, 'u').exec(law)?.[0] ?? '';
  const statute = kind === '法' || kind === '條例' || kind === '施行法';
  const self = `本${kind === '施行法' || kind === '' ? law : kind}`;
  const links: ArticleLink[] = [];
  let before: { end: number; own: boolean } | null = null;
  let other = false;
  for (const match of line.matchAll(MENTION)) {
    const { index: start } = match;
    const end = start + match[0].length;
    const lead = line.slice(0, start).trimEnd();
    const ownName = endsWithLaw(lead, law, longer) || endsWithLaw(lead, self, [`基${self}`]);
    const listed: boolean = before !== null && SAME_LAW.test(line.slice(before.end, start));
    const own: boolean = ownName || (listed ? before!.own : statute && !other && !LAW_WORD.test(lead) && !STATUTE_NAMED.test(lead));
    if (!own) other = true;
    before = { end, own };
    const ref = parseArticleRef(match[2] ? `${match[1]}之${match[2]}` : match[1]);
    if (own && ref && !(match[2] && NOT_A_SUB_NUMBER.test(line.slice(end)))) links.push({ start, end, article: articleKey(ref) });
  }
  return links;
}
