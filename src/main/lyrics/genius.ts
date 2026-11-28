import { load } from 'cheerio';
import { fetchRawResponse } from '../pageLoader';
import { stayOnHosts } from '../flow/skills/siteFetch';
import { raceAbort } from '../promiseRace';
import { config } from '../config';
import { searchWeb } from '../search/serp';
import type { LyricsQuery } from './lyricsService';
import type { LyricsDocument } from './lyricsOutput';

const geniusHost = (host: string): boolean => host === 'genius.com' || host === 'www.genius.com';
const stayOnGenius = stayOnHosts('Genius', geniusHost);

export function geniusPage(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !geniusHost(url.hostname)) return null;
    return /^\/[^/]+-lyrics\/?$/i.test(url.pathname) ? url.origin + url.pathname : null;
  } catch {
    return null;
  }
}

/** Match the page itself; a search result for a cover or a translation can rank first. */
export function geniusLyrics(html: string, query: LyricsQuery, url: string, fold: (value: string) => string): LyricsDocument | null {
  const $ = load(html);
  const title = $('h1').first().text().trim();
  const names = [query.title, ...(query.titleAliases ?? [])].map(fold);
  const artists = [query.artist ?? '', ...(query.artistAliases ?? [])].filter(Boolean).map(fold);
  if (!names.includes(fold(title))) return null;
  const artist = $('header a[href*="/artists/"], [class*="SongHeader"] a[href*="/artists/"], [class*="HeaderArtist"]').toArray()
    .map((node) => $(node).text().trim()).find((name) => artists.includes(fold(name)));
  if (!artist) return null;
  const parts = $('[data-lyrics-container]').map((_index, node) => {
    const part = $(node).clone();
    part.find('script,style,button,[aria-hidden="true"],[data-exclude-from-selection]').remove();
    part.find('br').replaceWith('\n');
    return part.text().trim();
  }).get().filter(Boolean);
  return parts.length ? { title, artist, source: 'Genius', url, text: parts.join('\n\n') } : null;
}

/** A candidate, never a source link until the returned page confirms both credits. */
export function geniusCandidate(query: LyricsQuery): string | null {
  const words = [query.artist, query.title].map((part) => (part ?? '').normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/['’]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase());
  if (!words.every(Boolean)) return null;
  const slug = words.join('-');
  return `https://genius.com/${slug[0].toUpperCase()}${slug.slice(1)}-lyrics`;
}

export async function readGenius(query: LyricsQuery, signal: AbortSignal, fold: (value: string) => string): Promise<LyricsDocument | null> {
  const stop = AbortSignal.any([signal, AbortSignal.timeout(25_000)]);
  const tried = new Set<string>();
  async function read(url: string): Promise<LyricsDocument | null> {
    stop.throwIfAborted();
    tried.add(url.toLowerCase());
    const { status, text, finalUrl } = await fetchRawResponse(url, { validateRedirectHost: stayOnGenius, signal: stop });
    if (status === 403 || status === 429) throw new Error(`Genius returned HTTP ${status}`);
    const page = geniusPage(finalUrl);
    return status === 200 && page ? geniusLyrics(text, query, page, fold) : null;
  }
  const candidate = geniusCandidate(query);
  const direct = candidate ? await read(candidate) : null;
  if (direct) return direct;
  const hits = await raceAbort(searchWeb(`site:genius.com "${query.artist}" "${query.title}"`, 'none', config.locale), stop);
  for (const hit of hits) {
    const url = geniusPage(hit.url);
    if (!url || tried.has(url.toLowerCase())) continue;
    const document = await read(url);
    if (document) return document;
    if (tried.size >= 4) break;
  }
  return null;
}
