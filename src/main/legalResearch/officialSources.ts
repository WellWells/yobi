import { load } from 'cheerio';
import { readCappedBody } from '../net/cappedBody';
import { assertPublicHttpUrl } from '../net/ssrfGuard';

export type LegalJurisdiction = 'TW' | 'JP' | 'EU' | 'UK' | 'US' | 'OTHER';
export interface LegalSource {
  title: string;
  url: string;
  text: string;
  kind: 'statute' | 'court' | 'agency';
  jurisdiction: LegalJurisdiction;
  asOf?: string;
  dateBasis?: 'snapshot' | 'published' | 'effective';
}
interface Policy {
  domains: string[];
  locale: string;
}
const POLICIES: Record<Exclude<LegalJurisdiction, 'OTHER'>, Policy> = {
  TW: { domains: ['gov.tw'], locale: 'zh-TW' },
  JP: { domains: ['go.jp'], locale: 'ja-JP' },
  EU: { domains: ['europa.eu'], locale: 'en-GB' },
  UK: { domains: ['gov.uk', 'legislation.gov.uk', 'judiciary.uk', 'nationalarchives.gov.uk', 'supremecourt.uk'], locale: 'en-GB' },
  US: { domains: ['gov'], locale: 'en-US' },
};
const OTHERS: [RegExp, Policy][] = [
  [/中國|中国|大陸|大陆|中華人民共和國|中华人民共和国|\b(?:china|prc)\b/i, { domains: ['gov.cn', 'court.gov.cn', 'npc.gov.cn'], locale: 'zh-CN' }],
  [/澳門|澳门|\b(?:macau|macao)\b/i, { domains: ['gov.mo', 'court.gov.mo'], locale: 'zh-MO' }],
  [/香港|\bhong kong\b/i, { domains: ['gov.hk', 'judiciary.hk'], locale: 'zh-HK' }],
  [/新加坡|星加坡|\bsingapore\b/i, { domains: ['gov.sg'], locale: 'en-SG' }],
  [/加拿大|\bcanad(?:a|ian)\b/i, { domains: ['canada.ca', 'gc.ca', 'scc-csc.ca', 'ontario.ca', 'gov.bc.ca', 'quebec.ca'], locale: 'en-CA' }],
  [/澳洲|澳大利亞|\baustralia(?:n)?\b/i, { domains: ['gov.au'], locale: 'en-AU' }],
  [/紐西蘭|\bnew zealand\b/i, { domains: ['govt.nz', 'courts.govt.nz'], locale: 'en-NZ' }],
];
export function officialPolicy(jurisdiction: LegalJurisdiction, query: string): Policy | undefined {
  if (jurisdiction !== 'OTHER') return POLICIES[jurisdiction];
  const policies = OTHERS.filter(([pattern]) => pattern.test(query));
  return policies.length === 1 ? policies[0][1] : undefined;
}

export function permitsUrl(raw: string, policy?: Policy): boolean {
  if (!policy) return false;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      policy.domains.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`));
  } catch { return false; }
}

export function officialRedirect(current: string, location: string): string {
  const next = new URL(location, current);
  if (next.protocol === 'http:' && !next.port && next.hostname === new URL(current).hostname) next.protocol = 'https:';
  return next.href;
}

export async function fetchOfficial(
  url: string, policy: Policy, signal: AbortSignal, init: RequestInit = {}, acceptPdf = false,
): Promise<{ text: string; url: string; pdf?: boolean }> {
  let current = url;
  for (let hop = 0; hop <= 3; hop++) {
    if (!permitsUrl(current, policy)) throw new Error('Unapproved official source');
    await assertPublicHttpUrl(current);
    signal.throwIfAborted();
    const response = await fetch(current, { ...init, signal, redirect: 'manual' });
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.get('location');
      await response.body?.cancel();
      if (!next || init.method === 'POST') throw new Error('Unexpected official source redirect');
      current = officialRedirect(current, next);
      continue;
    }
    const type = response.headers.get('content-type') ?? '';
    const pdf = acceptPdf && /application\/pdf/i.test(type);
    if (!response.ok || (!pdf && !/(?:html|json|text\/plain|xml)/i.test(type))) {
      await response.body?.cancel();
      throw new Error('Official source unavailable');
    }
    const body = await readCappedBody(response, 8_000_000);
    if (!body) throw new Error('Official source exceeded its size limit');
    if (pdf) {
      if (body.subarray(0, 5).toString() !== '%PDF-') throw new Error('Invalid official PDF');
      const { readPdfText } = await import('../flow/skills/pdfText');
      return { url: current, pdf: true, text: await readPdfText(body, new URL(current).pathname, { maxPages: 18, maxChars: 45_000 }) };
    }
    const charset = type.match(/charset=([\w-]+)/i)?.[1] ?? 'utf-8';
    return { url: current, text: new TextDecoder(charset).decode(body) };
  }
  throw new Error('Too many official redirects');
}

export function within<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const aborted = (): void => reject(signal.reason);
    if (signal.aborted) { aborted(); return; }
    signal.addEventListener('abort', aborted, { once: true });
    task.then(resolve, reject).finally(() => signal.removeEventListener('abort', aborted));
  });
}

export function keywords(query: string): string[] {
  return query.toLowerCase().split(/[^\p{L}\p{N}-]+/u).filter((word) => word.length > 1 &&
    !/^(?:the|of|in|and|for|or|on|to|a|an|by|act|hong|kong|singapore|canada|australia|香港|新加坡|加拿大|澳洲)$/i.test(word));
}

export function pageExcerpt(html: string, query: string, kind: LegalSource['kind']): Pick<LegalSource, 'title' | 'text'> | undefined {
  const $ = load(html);
  const title = [$('meta[property="og:title"]').attr('content') ?? '', $('h1').first().text(), $('title').text()]
    .map((text) => text.trim()).find(Boolean)?.slice(0, 220);
  if (!title) return;
  $('script,style,nav,header,footer,aside,input,select,button,noscript,template,iframe,[role=navigation],a:has(img)').remove();
  const root = $('.jud_content,article,main,[role=main],#main-content,#content,.cp,.page-content').first();
  const target = root.length ? root : $('body');
  const nodes = target.find('p,li,dd,blockquote,pre,td,.jud').toArray();
  const passages = nodes.filter((node) => {
    const length = $(node).text().trim().length;
    return length >= 14 && $(node).find('a').text().length < length * 0.48;
  }).map((node) => $(node).text());
  if (!passages.length && kind === 'court' && $('.jud_content').length) passages.push($('.jud_content').text());
  const text = bestPassage(passages, query);
  if (text) return { title, text };
}

export function bestPassage(passages: string[], query: string): string {
  const terms = keywords(query);
  let bestScore = 0;
  let text = '';
  for (const raw of passages) {
    const clean = raw.replace(/\s+/g, ' ').trim();
    const lower = clean.toLowerCase();
    const hits = terms.filter((term) => lower.includes(term));
    if (!hits.length) continue;
    const score = hits.length * 10 + Math.min(clean.length / 200, 3);
    if (score <= bestScore) continue;
    let at = clean.length <= 1_300 ? 0 : Math.max(0, lower.indexOf(hits[0]) - 100);
    if (at > 0) {
      const start = clean.slice(Math.max(0, at - 60), at).search(/[^。！？.!?]*$/);
      at = Math.max(0, at - 60) + start;
    }
    bestScore = score;
    text = clean.slice(at, at + 1_300);
  }
  return text;
}
