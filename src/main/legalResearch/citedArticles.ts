import { articleKey, endsWithLaw, foldLawText, paragraphCount, parseArticleRef } from '../../shared/lawArticle';
import { LAW_ARTICLES_MAX, lawWith, type LawArticle, type LawWidget } from '../../shared/widgets/law';
import { LAW_ALIASES } from '../twLaw/lawText';

const NUMERAL = '[\\d零〇一二兩三四五六七八九十百千]+';
const CITED = new RegExp(
  `(?:第\\s*(${NUMERAL}(?:-\\d+)?)\\s*[條条](?:\\s*之\\s*(${NUMERAL}))?|(?:§|\\bart(?:icle|\\.)?)\\s*(\\d+(?:-\\d+)?)|(?<=[法例則])\\s*(\\d+(?:-\\d+)?)\\s*[條条](?:\\s*之\\s*(${NUMERAL}))?)`, 'giu');
const AND = '\\s*[、,，與与及和或]\\s*';
const TO = '\\s*[至到~～-]\\s*';
const STEP = new RegExp(`^\\s*(${AND}|${TO})?\\s*(第)?\\s*(${NUMERAL})\\s*([項项](?:(?:${AND}|${TO})?\\s*第\\s*${NUMERAL}(?:${AND}${NUMERAL})*\\s*款)*)?`, 'u');
const IS_TO = new RegExp(`^${TO}$`, 'u');
const LAW_WORD = /(?:法|條例|条例|細則|细则|規則|规则|辦法|办法|準則|標準|通則|規程)$/u;
const SAME_AGAIN = /(?:(?<!基)本|同|該|该)(?:法|條例|条例|細則|细则|規則|规则|辦法|办法)$/u;
const OTHER_LAW = /(?<!依|無|方|辦|合|違|非|司|立|用|同|該|(?<!基)本)(?:法|條例|細則|規則)[之所的]?(?:規定|明定|所定|规定)$/u;
const PARTED = /[\s:|>()#.•–—-]+$/u;

export interface CitedArticle {
  laws: number[];
  article: string;
  paragraphs?: number[];
}

function calledBy(name: string): string[] {
  const rules = name.endsWith('施行細則') ? '施行細則' : '';
  const base = name.slice(0, name.length - rules.length);
  return [name, ...Object.keys(LAW_ALIASES).filter((short) => LAW_ALIASES[short] === name || (rules && LAW_ALIASES[short] === base)).map((short) => (LAW_ALIASES[short] === name ? short : short + rules))];
}

function slipsOf(name: string): string[] {
  if (name.length < 5 || name.length > 15) return [];
  return Array.from({ length: name.length - 3 }, (_, i) => name.slice(0, i + 1) + name.slice(i + 2));
}

function paragraphsAfter(text: string): number[] {
  const named: number[] = [];
  let waiting: number[] = [];
  let rest = text;
  for (let step = STEP.exec(rest); step; step = STEP.exec(rest)) {
    const [whole, between, ordinal, numeral, unit] = step;
    const first = named.length + waiting.length === 0;
    if (first ? between !== undefined || !ordinal : between === undefined) break;
    const n = parseArticleRef(numeral)?.main ?? 0;
    const from = between !== undefined && IS_TO.test(between) ? (waiting.at(-1) ?? named.at(-1) ?? n) + 1 : n;
    for (let one = Math.min(from, n); one <= n && one < from + 40; one++) waiting.push(one);
    if (unit) { named.push(...waiting); waiting = []; }
    rest = rest.slice(whole.length);
  }
  return [...new Set(named)].filter((n) => n > 0);
}

export function citedArticles(raw: string, widget: LawWidget): CitedArticle[] {
  const words = raw.normalize('NFKC').replace(/[*_`「」《》〈〉]/g, '').replaceAll('台', '臺');
  const names = widget.l.map(({ n, o = [] }) => ({ called: [...calledBy(n), ...slipsOf(n)].map(foldLawText), longer: o.map(foldLawText) }));
  const named = (lead: string): number[] => {
    const lengths = names.map(({ called, longer }) => Math.max(0, ...called.filter((name) => endsWithLaw(lead, name, longer)).map((name) => name.length)));
    const longest = Math.max(...lengths);
    return longest === 0 ? [] : lengths.flatMap((length, i) => (length === longest ? [i] : []));
  };
  const namedIn = (between: string): number[] | null => {
    for (let end = between.length; end > 0; end--) {
      const lead = between.slice(0, end);
      const found = named(lead.replace(/[之所的]?(?:規定|明定|所定|规定)$/u, ''));
      if (found.length > 0) return found;
      if (OTHER_LAW.test(lead) || names.some(({ longer }) => longer.some((name) => lead.endsWith(name)))) return [];
    }
    return null;
  };
  let laws = widget.l.map((_, i) => i);
  let before = 0;
  const cited: CitedArticle[] = [];
  for (const match of words.matchAll(CITED)) {
    const between = foldLawText(words.slice(Math.max(before, match.index - 200), match.index).replace(PARTED, ''));
    const direct = named(between);
    if (direct.length > 0) laws = direct;
    else if (/(?<!法|條例)施行細則$/u.test(between)) laws = widget.l.flatMap(({ n }, i) => (n.endsWith('施行細則') ? [i] : []));
    else if (LAW_WORD.test(between) && !SAME_AGAIN.test(between)) laws = [];
    else laws = namedIn(between) ?? laws;
    before = match.index + match[0].length;
    const ref = parseArticleRef(`${match[1] ?? match[3] ?? match[4]}${match[2] ?? match[5] ? `之${match[2] ?? match[5]}` : ''}`);
    if (!ref || laws.length === 0) continue;
    const paragraphs = paragraphsAfter(words.slice(before, before + 120));
    cited.push({ laws, article: articleKey(ref), ...(paragraphs.length > 0 ? { paragraphs } : {}) });
  }
  return cited;
}

export function lawCited(widget: LawWidget, answer: string, question = ''): LawWidget | null {
  const inAnswer = citedArticles(answer, widget);
  const found = new Map<LawArticle, Set<number>>();
  for (const { laws, article, paragraphs = [] } of [...inAnswer, ...citedArticles(question, widget).map(({ paragraphs: _asked, ...one }) => one)] as CitedArticle[]) {
    for (const one of widget.a.filter(({ l, n }) => n === article && laws.includes(l))) {
      const held = found.get(one) ?? new Set<number>();
      for (const paragraph of paragraphs) held.add(paragraph);
      found.set(one, held);
    }
  }
  if (found.size === 0) return null;
  return lawWith(widget, [...found].map(([{ j: _before, ...one }, named]) => {
    const j = [...named].filter((paragraph) => paragraph <= paragraphCount(one.b)).sort((a, b) => a - b);
    return { ...one, ...(j.length > 0 ? { j } : {}) };
  }));
}

export function lawThatFits(widget: LawWidget, maxChars: number): LawWidget {
  for (let count = Math.min(widget.a.length, LAW_ARTICLES_MAX); count > 1; count--) {
    const left = widget.a.length - count;
    const kept = { ...lawWith(widget, widget.a.slice(0, count)), ...(left > 0 ? { o: left } : {}) };
    if (JSON.stringify(kept).length <= maxChars) return kept;
  }
  return { ...lawWith(widget, widget.a.slice(0, 1)), ...(widget.a.length > 1 ? { o: widget.a.length - 1 } : {}) };
}
