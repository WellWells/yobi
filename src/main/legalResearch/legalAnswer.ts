import { lawUrl, parseArticleRef } from '../twLaw/lawText';
import type { LawIndex, LawRow } from '../twLaw/lawIndex';
import { parseTaiwanDocket, parseTaiwanDockets } from './legalDocket';
import type { LegalEvidence } from './legalEvidence';
import { exactLaw, itemCount, lawNameTails, paragraphCount, statuteMentions, type StatuteMention } from './legalStatutes';

const QUOTE = /「([^「」]{12,})」/g;
const CONSTITUTIONAL = /釋字\s*第?\s*(\d{1,3})\s*號/g;

export interface CheckedLegalAnswer {
  text: string;
  removed: number;
  corrected: number;
  dropped: { sentence: string; reason: 'judgment' | 'quote' | 'article' }[];
}

function fold(text: string): string {
  return text.normalize('NFKC').replace(/[\s\p{P}]/gu, '').replaceAll('台', '臺');
}

function compact(text: string): string {
  return text.replace(/\s+/g, '');
}

type Docket = NonNullable<ReturnType<typeof parseTaiwanDocket>>;

function sameDocket(cited: Docket, claim: Docket): boolean {
  return cited.year === claim.year && cited.number === claim.number &&
    cited.type.replaceAll('臺', '台') === claim.type.replaceAll('臺', '台') && (!claim.court || !cited.court || claim.court === cited.court);
}

function docketsRead(evidence: LegalEvidence): Docket[] {
  const cached = readDockets.get(evidence);
  if (cached && cached.count === evidence.items.length) return cached.dockets;
  const dockets = evidence.items.filter((item) => item.kind === 'court').flatMap((item) => {
    const title = parseTaiwanDocket(compact(item.title));
    return [...(title ? [title] : []), ...parseTaiwanDockets(compact(item.text))];
  });
  readDockets.set(evidence, { count: evidence.items.length, dockets });
  return dockets;
}
const readDockets = new WeakMap<LegalEvidence, { count: number; dockets: Docket[] }>();

function namedJudgmentsRead(sentence: string, evidence: LegalEvidence): boolean {
  const claims = parseTaiwanDockets(compact(sentence));
  const read = claims.length ? docketsRead(evidence) : [];
  for (const claim of claims) {
    if (!read.some((cited) => sameDocket(cited, claim))) return false;
  }
  for (const match of sentence.matchAll(CONSTITUTIONAL)) {
    const named = `釋字第${match[1]}號`;
    if (!evidence.items.some((item) => compact(item.kind === 'court' ? item.title + item.text : item.title).includes(named))) return false;
  }
  return true;
}

const ATTRIBUTED = /(?:規定|明定|明文|載明|記載|條文|原文|判決|裁定|判例|解釋|法院|本院|法官|指出|認為|認定|闡明|謂|略以|稱：|表示：)[^「」。！？\n]{0,8}$/u;

const CLAIM_NAMED = /^(?:的|之|這種|這個)?(?:說法|主張|論點|抗辯|辯解|理由)/u;
const HYPOTHETICAL = /(?:若|如果|假如|假設|例如|譬如|像是)[^「」。！？\n]{0,8}$/u;
const RESTATED = /(?:也就是|亦即|這種|這類|這樣的)[^「」。！？\n]{0,4}$/u;
const PRIVATE_RULE = /(?:公司|契約|合約|工作規則|雇主|老闆|房東|店家|學校|規章)[^「」。！？\n]{0,8}(?:規定|載明|記載|條文)[^「」。！？\n]{0,8}$/u;

function fromUserWords(quote: string, userWords: string): boolean {
  const text = fold(quote);
  if (text.length < 4) return false;
  const words = fold(userWords);
  let hits = 0;
  for (let at = 0; at < text.length - 1; at += 1) if (words.includes(text.slice(at, at + 2))) hits += 1;
  return hits / (text.length - 1) >= 0.5;
}

function quotesRead(sentence: string, evidence: LegalEvidence, userWords: string): boolean {
  const corpus = [userWords, ...evidence.items.map((item) => item.text)].map(fold);
  for (const match of sentence.matchAll(QUOTE)) {
    if (!ATTRIBUTED.test(sentence.slice(0, match.index))) continue;
    if (CLAIM_NAMED.test(sentence.slice(match.index + match[0].length))) continue;
    if (HYPOTHETICAL.test(sentence.slice(0, match.index))) continue;
    if (RESTATED.test(sentence.slice(0, match.index)) || PRIVATE_RULE.test(sentence.slice(0, match.index))) continue;
    if (fromUserWords(match[1], userWords)) continue;
    const pieces = match[1].split(/…+|\.{3,}|⋯+/).map(fold).filter((piece) => piece.length >= 6);
    if (pieces.some((piece) => !corpus.some((text) => text.includes(piece)))) return false;
  }
  return true;
}

interface Resolved { mention: StatuteMention; law: LawRow; tailStart: number; body: string }

const FOREIGN_LAW = /(?:日本|美國|英國|德國|法國|韓國|南韓|中國|大陸|香港|澳門|新加坡|歐盟|瑞士|奧地利|義大利|荷蘭|加拿大|澳洲|紐約州|加州)(?:的|之)?$/u;

function resolveMention(index: LawIndex, mention: StatuteMention): Resolved | 'missing' | undefined {
  for (const tail of lawNameTails(mention.law)) {
    const law = exactLaw(index, tail);
    if (!law) continue;
    if (FOREIGN_LAW.test(mention.law.slice(0, mention.law.length - tail.length))) return undefined;
    const ref = parseArticleRef(mention.article);
    if (!ref) return undefined;
    const [row] = index.articles(law.id, [{ from: ref, to: ref }], 1);
    if (!row || row.no !== mention.article) return 'missing';
    return { mention, law, tailStart: mention.start + (mention.law.length - tail.length), body: row.body };
  }
  return undefined;
}

function checkStatutes(sentence: string, index: LawIndex | undefined, linked: Set<string>, fix: { corrected: number }): string | undefined {
  if (!index) return sentence;
  let out = '';
  let at = 0;
  for (const mention of statuteMentions(sentence)) {
    const resolved = resolveMention(index, mention);
    if (resolved === 'missing') return undefined;
    if (!resolved) continue;
    let citation = sentence.slice(resolved.tailStart, mention.end);
    const tooFar = (mention.paragraph !== undefined && mention.paragraph > paragraphCount(resolved.body)) ||
      (mention.paragraph !== undefined && mention.item !== undefined && mention.item > itemCount(resolved.body, mention.paragraph));
    if (tooFar) {
      citation = citation.replace(/\s*第\s*[\d０-９零〇一二兩三四五六七八九十百千]+\s*項(?:\s*第\s*[\d０-９零〇一二兩三四五六七八九十百千]+\s*款)?$/u, '');
      fix.corrected += 1;
    }
    const key = `${resolved.law.pcode}/${mention.article}`;
    const insideLink = /\[[^\]]*$/.test(sentence.slice(0, resolved.tailStart));
    const link = !insideLink && !linked.has(key) ? `[${citation}](${lawUrl(resolved.law.pcode, mention.article)})` : citation;
    if (link !== citation) linked.add(key);
    out += sentence.slice(at, resolved.tailStart) + link;
    at = mention.end;
  }
  return out + sentence.slice(at);
}

function sentences(line: string): string[] {
  return line.match(/[^。！？!?]+(?:[。！？!?]+[」』）)\]]*|$)/gu) ?? [line];
}

function balanceBold(text: string): string {
  const marks = text.split('**').length - 1;
  if (marks % 2 === 0) return text;
  const at = text.trimEnd().endsWith('**') ? text.lastIndexOf('**') : text.indexOf('**');
  return text.slice(0, at) + text.slice(at + 2);
}

export function checkLegalAnswer(answer: string, evidence: LegalEvidence, userWords: string): CheckedLegalAnswer {
  const dropped: CheckedLegalAnswer['dropped'] = [];
  const fix = { corrected: 0 };
  const linked = new Set<string>();
  let fenced = false;
  const lines = answer.split('\n').flatMap((line) => {
    if (/^\s*(?:```|~~~)/.test(line)) {
      fenced = !fenced;
      return [line];
    }
    if (fenced || !line.trim() || /^\s*#{1,6}\s/.test(line)) return [line];
    if (/^\s*\|/.test(line)) {
      if (/^\s*\|[\s:|-]+\|?\s*$/.test(line)) return [line];
      const checked: string[] = [];
      for (const sentence of sentences(line)) {
        const reason = !namedJudgmentsRead(sentence, evidence) ? 'judgment' as const
          : !quotesRead(sentence, evidence, userWords) ? 'quote' as const : undefined;
        const text = reason ? undefined : checkStatutes(sentence, evidence.index, linked, fix);
        if (text === undefined) {
          dropped.push({ sentence: line.trim(), reason: reason ?? 'article' });
          return [];
        }
        checked.push(text);
      }
      return [checked.join('')];
    }
    const lead = /^\s*(?:(?:[-*+]|\d+[.)]|>)\s+)?(?:\*\*[^*]{1,40}\*\*[:：]?\s*)?/.exec(line)?.[0] ?? '';
    if (!namedJudgmentsRead(lead, evidence)) {
      dropped.push({ sentence: line.trim(), reason: 'judgment' });
      return [];
    }
    const body = sentences(line.slice(lead.length)).flatMap((sentence) => {
      const reason = !namedJudgmentsRead(sentence, evidence) ? 'judgment' as const
        : !quotesRead(sentence, evidence, userWords) ? 'quote' as const : undefined;
      const checked = reason ? undefined : checkStatutes(sentence, evidence.index, linked, fix);
      if (checked === undefined) {
        dropped.push({ sentence: sentence.trim(), reason: reason ?? 'article' });
        return [];
      }
      return [checked];
    }).join('');
    if (!line.slice(lead.length).trim()) return [line];
    return /[\p{L}\p{N}]/u.test(body) ? [lead + balanceBold(body.replace(/^\s+/, ''))] : [];
  });
  return { text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(), removed: dropped.length, corrected: fix.corrected, dropped };
}
