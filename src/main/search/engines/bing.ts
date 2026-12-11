import { load } from 'cheerio';
import { fetchRawResponse } from '../../pageLoader';
import { CLEAN_UA } from '../../userAgent';
import type { SerpHit } from '../types';
import { acceptLanguageFor, createEngineGate, retryAfterMs, SerpChallengeError, SerpUnusableError } from './gate';
import { parseSerpDate } from './serpDate';

const ENGINE = 'Bing';

export const BING_MARKET: Record<string, { setlang: string; cc: string }> = {
  'zh-TW': { setlang: 'zh-Hant', cc: 'TW' },
  'zh-CN': { setlang: 'zh-Hans', cc: 'CN' },
  'en-US': { setlang: 'en', cc: 'US' },
  de: { setlang: 'de', cc: 'DE' },
  es: { setlang: 'es', cc: 'ES' },
  fr: { setlang: 'fr', cc: 'FR' },
  ja: { setlang: 'ja', cc: 'JP' },
  ko: { setlang: 'ko', cc: 'KR' },
  'pt-BR': { setlang: 'pt-BR', cc: 'BR' },
};

export const BING_REFILL_MS = 2_000;
export const BING_COOLDOWN_MS = 10 * 60_000;

export const bingGate = createEngineGate({
  engine: ENGINE,
  concurrency: 2,
  burst: 3,
  refillMs: BING_REFILL_MS,
  cooldownMs: BING_COOLDOWN_MS,
  maxWaitMs: 4_000,
  jitterMs: 1_000,
});

export async function searchBing(query: string, locale: string): Promise<SerpHit[]> {
  const market = BING_MARKET[locale];
  const params = new URLSearchParams({ q: query, ...(market ?? {}) });
  const response = await bingGate.run(() => fetchRawResponse(`https://www.bing.com/search?${params.toString()}`, {
    headers: { 'User-Agent': CLEAN_UA, 'Accept-Language': acceptLanguageFor(locale) },
  }));
  if (response.status === 429) {
    bingGate.block(retryAfterMs(response.headers?.['retry-after']));
    throw new SerpChallengeError(ENGINE, 'HTTP 429');
  }
  if (response.status >= 400) throw new Error(`${ENGINE} answered HTTP ${response.status}`);
  const { hits, noResults, marked } = parseBingSerp(response.text);
  if (hits.length === 0 && !noResults) {
    bingGate.block();
    throw new SerpChallengeError(ENGINE, `no results on a ${response.text.length}-byte page`);
  }
  bingGate.answered();
  if (hits.length > 0 && matchedFirstWordOnly(query, marked)) {
    throw new SerpUnusableError(ENGINE, 'matched only the first word of the query');
  }
  return hits;
}

const UNSPACED_SCRIPT_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

function marksWord(mark: string, word: string): boolean {
  if (mark.includes(word)) return true;
  if (!word.includes(mark)) return false;
  return UNSPACED_SCRIPT_RE.test(mark) || (mark.length >= 3 && word.startsWith(mark));
}

export function matchedFirstWordOnly(query: string, marked: readonly string[]): boolean {
  const words = [...new Set(query.toLowerCase().replace(/["“”]/g, ' ').split(/\s+/)
    .filter((word) => word && word !== 'or' && !word.includes(':')))];
  const marks = marked.map((mark) => mark.trim().toLowerCase()).filter(Boolean);
  if (words.length < 2 || marks.length === 0) return false;
  const beyond = marks.filter((mark) => !words[0].includes(mark));
  return !words.slice(1).some((word) => beyond.some((mark) => marksWord(mark, word)));
}

export function parseBingSerp(html: string, now: Date = new Date()): { hits: SerpHit[]; noResults: boolean; marked: string[] } {
  const $ = load(html);
  const hits: SerpHit[] = [];
  const marked: string[] = [];
  $('li.b_algo').each((_, el) => {
    const item = $(el);
    const anchor = item.find('h2 a').first();
    const title = anchor.text().trim();
    const url = resolveBingHref(anchor.attr('href') ?? '');
    if (!title || !url) return;
    item.find('strong').each((_i, mark) => { marked.push($(mark).text()); });
    const caption = item.find('.b_caption p').first();
    const stamp = caption.find('.news_dt').first();
    const date = parseSerpDate(stamp.text(), now);
    stamp.remove();
    const snippet = caption.text().replace(/^[\s ·]+/u, '').trim();
    hits.push({ title, url, ...(snippet ? { snippet } : {}), ...(date ? { date } : {}) });
  });
  return { hits, noResults: $('.b_no').length > 0, marked };
}

export function resolveBingHref(href: string): string {
  const trimmed = href.trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed, 'https://www.bing.com/');
    if (u.hostname.endsWith('bing.com')) {
      const encoded = u.searchParams.get('u');
      if (!encoded?.startsWith('a1')) return '';
      return httpUrl(Buffer.from(encoded.slice(2), 'base64url').toString('utf8'));
    }
    return httpUrl(u.href);
  } catch {
    return '';
  }
}

function httpUrl(candidate: string): string {
  try {
    const u = new URL(candidate);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}
