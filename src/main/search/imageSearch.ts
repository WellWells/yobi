import { load } from 'cheerio';
import { fetchRawResponse } from '../pageLoader';
import { CLEAN_UA } from '../userAgent';
import { BING_MARKET, bingGate } from './engines/bing';
import { acceptLanguageFor, retryAfterMs, SerpChallengeError } from './engines/gate';

const ENGINE = 'Bing images';
const PAGE_SIZE = 35;

export interface ImageHit {
  title: string;
  image: string;
  thumbnail: string;
  page: string;
  width?: number;
  height?: number;
}

function httpsOrHttp(value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

function dimension(value: string | null): number | undefined {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function sizeFromHref(href: string | undefined): { width?: number; height?: number } {
  if (!href) return {};
  try {
    const params = new URL(href, 'https://www.bing.com/').searchParams;
    const width = dimension(params.get('expw'));
    const height = dimension(params.get('exph'));
    return width && height ? { width, height } : {};
  } catch {
    return {};
  }
}

export function parseBingImages(html: string): ImageHit[] {
  const $ = load(html);
  const hits: ImageHit[] = [];
  const seen = new Set<string>();
  $('a.iusc[m]').each((_, el) => {
    let meta: Record<string, unknown>;
    try {
      meta = JSON.parse($(el).attr('m') ?? '') as Record<string, unknown>;
    } catch {
      return;
    }
    const image = httpsOrHttp(meta.murl);
    const thumbnail = httpsOrHttp(meta.turl);
    if (!image || seen.has(image)) return;
    seen.add(image);
    const title = typeof meta.t === 'string' ? meta.t.replace(/\s+/g, ' ').trim() : '';
    hits.push({ title, image, thumbnail, page: httpsOrHttp(meta.purl), ...sizeFromHref($(el).attr('href')) });
  });
  return hits;
}

export async function searchImages(query: string, locale: string, signal?: AbortSignal): Promise<ImageHit[]> {
  const params = new URLSearchParams({ q: query, first: '0', count: String(PAGE_SIZE), mmasync: '1', ...(BING_MARKET[locale] ?? {}) });
  const response = await bingGate.run(() => fetchRawResponse(`https://www.bing.com/images/async?${params.toString()}`, {
    headers: { 'User-Agent': CLEAN_UA, 'Accept-Language': acceptLanguageFor(locale) },
    ...(signal ? { signal } : {}),
  }));
  if (response.status === 429) {
    bingGate.block(retryAfterMs(response.headers?.['retry-after']));
    throw new SerpChallengeError(ENGINE, 'HTTP 429');
  }
  if (response.status >= 400) throw new Error(`${ENGINE} answered HTTP ${response.status}`);
  bingGate.answered();
  return parseBingImages(response.text);
}
