import { load } from 'cheerio';
import { PROVIDER_URLS } from '../shared/types';
import type { FeedCandidate } from '../shared/types';
import { isHttpUrl } from '../shared/webUrl';
import { pictureLinkOf } from '../shared/pictureLink';
import { loadPageResult, fetchRawText, fetchRawResponse, ensureHttpScheme } from './pageLoader';
import type { PageLoadResult } from './pageLoader';
import { runParserBlocks, runCssSelector, parseRssFeed, extractFeedLinks } from './parserBlocks';
import type { ParserBlock, ParserBlockType, RssFeedItem } from './parserBlocks';
import { isFeedDocument } from './feedParse';
import { isYoutubeUrl, fetchYoutubeVideo } from './youtubeTranscript';
import { raceAbort } from './promiseRace';
import { splitMapsQuestion } from './mapQuestion';
import { placeLineOf } from '../shared/placeLine';
import { resolveMapsPrompt } from './mapUrlPrompt';
import { resolveAgodaPrompt, splitAgodaQuestion } from './agodaUrlPrompt';
import { isAgodaHotelUrl } from './agodaReviews';
import { mapsLinksRecognized } from './linkRecognition';
import type { MapPlaceRef } from '../shared/conversationDoc';
import { withVideoSlots } from '../shared/youtubePrompt';
import { fillTemplate } from '../shared/fillTemplate';
import { fenceUntrusted } from '../shared/promptFencing';
import { withPromptLanguage } from '../shared/promptLanguage';
import { askerLocale } from './askerLanguage';
import { isVerificationWall, VerificationWallError } from './net/verificationWall';
import { SignInPageError, sentToSignIn } from './net/signInPage';

export { fetchRawText, fetchRawResponse, ensureHttpScheme, runParserBlocks, runCssSelector, parseRssFeed, extractFeedLinks, withVideoSlots };
export type { ParserBlock, ParserBlockType, RssFeedItem };

export const MAX_CONTENT_CHARS = 80_000;

export interface UrlParseResult {
  title: string;
  url: string;
  cleanedText: string;
  truncated: boolean;
  image?: string;
}

export interface FetchAndParseOptions {
  rawHtml?: boolean;
  bodyText?: boolean;
  xmlMode?: boolean;
  parserBlocks?: ParserBlock[];
  maxChars?: number;
  signal?: AbortSignal;
}

export function isSingleUrl(text: string): boolean {
  const trimmed = text.trim();
  return !/\s/.test(trimmed) && isHttpUrl(trimmed);
}

function feedTitle(rawXml: string): string {
  try {
    const $ = load(rawXml, { xmlMode: true });
    return ($('channel > title').first().text() || $('feed > title').first().text() || '').trim();
  } catch {
    return '';
  }
}

const COMMON_FEED_PATHS = ['/feed/', '/feed', '/rss', '/rss.xml', '/feed.xml', '/atom.xml', '/index.xml'];

export async function discoverFeeds(siteUrl: string): Promise<FeedCandidate[]> {
  const trimmed = siteUrl.trim();
  if (!trimmed) return [];

  let unread: unknown;
  let landedAt = trimmed;
  try {
    const { status, text, finalUrl } = await fetchRawResponse(trimmed, { validateRedirectHost: () => undefined });
    if (parseRssFeed(text, finalUrl).length > 0 || (status < 400 && isFeedDocument(text))) {
      return [{ url: trimmed, title: feedTitle(text) }];
    }
    landedAt = finalUrl;
    const declared = extractFeedLinks(text, landedAt);
    if (declared.length > 0) return declared;
    if (status >= 400) unread = new Error(`HTTP ${status}`);
  } catch (err) {
    unread = err;
  }

  const probed = await probeCommonFeedPaths(landedAt);
  if (probed.length === 0 && unread !== undefined) throw unread;
  return probed;
}

async function probeCommonFeedPaths(siteUrl: string): Promise<FeedCandidate[]> {
  let origin: string;
  try {
    origin = new URL(siteUrl).origin;
  } catch {
    return [];
  }

  const probes = await Promise.allSettled(
    COMMON_FEED_PATHS.map(async (p): Promise<FeedCandidate> => {
      const url = new URL(p, origin).href;
      const candidate = await fetchRawText(url);
      if (parseRssFeed(candidate, url).length === 0) throw new Error('not a feed');
      return { url, title: feedTitle(candidate) };
    }),
  );

  for (const probe of probes) {
    if (probe.status === 'fulfilled') return [probe.value];
  }
  return [];
}

export async function fetchAndParse(url: string, options?: FetchAndParseOptions): Promise<UrlParseResult> {
  if (options?.rawHtml && !options.parserBlocks?.length && !options.xmlMode && !options.bodyText) {
    return rawHtmlOf(await loadPageResult(url, undefined, options.signal), url, options.maxChars);
  }

  const { html, finalUrl } = await loadPageResult(url, undefined, options?.signal);
  const textWanted = !options?.parserBlocks?.length && !options?.xmlMode;
  if (textWanted && finalUrl && sentToSignIn(url, finalUrl)) throw new SignInPageError(url);

  if (options?.parserBlocks && options.parserBlocks.length > 0) {
    const parserOutput = runParserBlocks(html, url, options.parserBlocks, options?.xmlMode);
    return { title: url, url, cleanedText: parserOutput, truncated: false };
  }

  if (options?.xmlMode) {
    const raw = html.length > MAX_CONTENT_CHARS ? html.slice(0, MAX_CONTENT_CHARS) : html;
    return { title: url, url, cleanedText: raw, truncated: html.length > MAX_CONTENT_CHARS };
  }

  const parsed = options?.bodyText ? bodyTextOf(html, url) : parseHtml(html, url);
  if (isVerificationWall(html, parsed.cleanedText.length)) throw new VerificationWallError(url);
  return parsed;
}

function rawHtmlOf({ html, finalUrl }: PageLoadResult, requestedUrl: string, maxChars?: number): UrlParseResult {
  const served = finalUrl || requestedUrl;
  const limit = maxChars ?? MAX_CONTENT_CHARS;
  const raw = html.length > limit ? html.slice(0, limit) : html;
  return {
    title: requestedUrl,
    url: served,
    cleanedText: raw,
    truncated: html.length > limit,
    image: extractCoverImage(html, served),
  };
}

export function buildUrlAnalysisPrompt(
  result: UrlParseResult,
  promptTemplate: string,
  truncatedLabel: string,
): string {
  const page = fenceUntrusted('page', result.cleanedText);
  const body = result.truncated ? `${page}\n\n${truncatedLabel}` : page;

  return promptTemplate
    .replace(/\{\{title\}\}/g, () => result.title)
    .replace(/\{\{url\}\}/g, () => result.url)
    .replace(/\{\{cleaned_text\}\}/g, () => body);
}

export function buildYoutubePrompt(
  template: string,
  vars: { title: string; url: string; transcript: string },
): string {
  return template
    .replace(/\{\{title\}\}/g, () => vars.title)
    .replace(/\{\{url\}\}/g, () => vars.url)
    .replace(/\{\{transcript\}\}/g, () => vars.transcript);
}

function absoluteHttpUrl(raw: string | undefined, base: string): string {
  const trimmed = raw?.trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed, base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

function pickCoverImage($: ReturnType<typeof load>, sourceUrl: string): string {
  const candidates = [
    $('meta[property="og:image"]').attr('content'),
    $('meta[property="og:image:url"]').attr('content'),
    $('meta[name="twitter:image"]').attr('content'),
    $('meta[name="twitter:image:src"]').attr('content'),
  ];
  for (const raw of candidates) {
    const abs = absoluteHttpUrl(raw, sourceUrl);
    if (abs) return abs;
  }
  return '';
}

function extractCoverImage(html: string, sourceUrl: string): string {
  try {
    return pickCoverImage(load(`<html>${html}</html>`), sourceUrl);
  } catch {
    return '';
  }
}

export function bodyTextOf(html: string, sourceUrl: string): UrlParseResult {
  const $ = load(`<html>${html}</html>`);
  const image = pickCoverImage($, sourceUrl);
  const title = $('title').first().text().trim() || sourceUrl;

  $('script, style, noscript, iframe').remove();

  const text = ($('body').text() || $.text() || '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const truncated = text.length > MAX_CONTENT_CHARS;
  return {
    title,
    url: sourceUrl,
    cleanedText: truncated ? text.slice(0, MAX_CONTENT_CHARS) : text,
    truncated,
    image,
  };
}

export interface ParseHtmlOptions {
  blockBreaks?: boolean;
  discussion?: boolean;
}

const BLOCK_BREAK_SELECTOR =
  'p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre, tr, dt, dd, figcaption, section, article';

export function parseHtml(html: string, sourceUrl: string, options?: ParseHtmlOptions): UrlParseResult {
  const fullHtml = `<html>${html}</html>`;
  const $ = load(fullHtml);

  const image = pickCoverImage($, sourceUrl);

  $(
    'script, style, noscript, iframe, nav, footer, header, aside, ' +
    '[role="banner"], [role="navigation"], [role="complementary"], ' +
    '[aria-hidden="true"], .ad, .advertisement, .sidebar, .menu, .cookie-banner',
  ).remove();

  const title = $('title').first().text().trim() || sourceUrl;

  if (options?.blockBreaks) {
    $('br').replaceWith('\n');
    $(BLOCK_BREAK_SELECTOR).each((_, el) => {
      $(el).append('\n\n');
    });
  }

  const contentEl = $(options?.discussion ? '[role="main"], main' : 'article, [role="main"], main').first();
  const rawText = (contentEl.length ? contentEl : $('body')).text();

  const cleanedText = rawText
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (cleanedText.length <= MAX_CONTENT_CHARS) {
    return { title, url: sourceUrl, cleanedText, truncated: false, image };
  }

  return {
    title,
    url: sourceUrl,
    cleanedText: cleanedText.slice(0, MAX_CONTENT_CHARS),
    truncated: true,
    image,
  };
}

interface UrlPromptContext {
  langData: Record<string, string>;
  youtubePrompt: string;
  targetUrl: string;
  preserveTarget?: boolean;
  onLog: (msg: string) => void;
  hotelReviews?: boolean;
  signal?: AbortSignal;
  pictures?: boolean;
}

export interface ResolvedPrompt {
  prompt: string;
  forceProviderUrl?: string;
  title?: string;
  displayPrompt?: string;
  map?: MapPlaceRef;
  placePhotos?: string[];
  picture?: string;
}

export function pinsProvider(resolved: ResolvedPrompt): boolean {
  return Boolean(resolved.forceProviderUrl) && !resolved.map;
}

export async function resolveUrlPrompt(typed: string, ctx: UrlPromptContext): Promise<ResolvedPrompt> {
  const maps = mapsLinksRecognized();
  const place = maps ? placeLineOf(typed) : null;
  const text = place ? place.link : typed;
  if (!isSingleUrl(text)) {
    const asked = maps ? splitMapsQuestion(text) : null;
    if (asked) return await resolveMapsPrompt(asked.url, asked.question, ctx) ?? { prompt: text };
    const hotel = ctx.hotelReviews ? splitAgodaQuestion(text) : null;
    if (hotel) return await resolveAgodaPrompt(hotel.url, hotel.question, ctx) ?? { prompt: text };
    return { prompt: text };
  }

  if (isYoutubeUrl(text)) return resolveYoutubePrompt(text, ctx);

  if (place) {
    const report = await resolveMapsPrompt(place.link, '', { ...ctx, withPhotos: place.action === null });
    if (report) return report;
  }

  if (ctx.hotelReviews && isAgodaHotelUrl(text)) {
    const hotel = await resolveAgodaPrompt(text.trim(), '', ctx);
    if (hotel) return hotel;
  }

  const pictureLink = ctx.pictures ? pictureLinkOf(text) : null;
  if (pictureLink) {
    const picture = await resolvePictureLink(pictureLink, ctx);
    if (picture) return picture;
  }

  const logFetching = ctx.langData['urlParser.log.fetching'] ?? '🔗 URL detected — fetching page content...';
  ctx.onLog(logFetching);

  try {
    const parsed = await readLinkedPage(text.trim(), ctx.signal) ?? await fetchAndParse(text, { signal: ctx.signal });
    const promptTemplate = ctx.langData['urlParser.prompt'] ?? '';
    const truncatedLabel = ctx.langData['urlParser.truncated']
      ?? '(The page was too long and the rest was not sent. End the summary with a note that it is incomplete.)';
    const prompt = buildUrlAnalysisPrompt(parsed, promptTemplate, truncatedLabel);
    const logDone = fillTemplate(ctx.langData['urlParser.log.done'] ?? '🔗 Fetched {{chars}} chars — wrapping analysis prompt...', { chars: String(parsed.cleanedText.length) });
    ctx.onLog(logDone);
    return { prompt, displayPrompt: text.trim() };
  } catch (err) {
    if (ctx.signal?.aborted) throw err;
    const errMsg = err instanceof Error ? err.message : String(err);
    const logError = fillTemplate(ctx.langData['urlParser.log.error'] ?? '❌ URL fetch failed: {{error}} (sending raw URL instead)', { error: errMsg });
    ctx.onLog(logError);
    return { prompt: text };
  }
}

async function resolvePictureLink(link: string, ctx: UrlPromptContext): Promise<ResolvedPrompt | null> {
  const { buildPictureLinkPrompt, fetchLinkedPicture } = await import('./pageRead/linkedPicture');
  const picture = await fetchLinkedPicture(link, ctx.signal, ctx.onLog);
  return picture ? { prompt: buildPictureLinkPrompt(link, askerLocale()), displayPrompt: link, picture } : null;
}

async function readLinkedPage(link: string, signal?: AbortSignal): Promise<UrlParseResult | null> {
  return (await import('./pageRead/pageUrlPrompt')).pagePromptFor(link, signal);
}

async function resolveYoutubePrompt(text: string, ctx: UrlPromptContext): Promise<ResolvedPrompt> {
  ctx.onLog(ctx.langData['youtube.log.fetching'] ?? '▶️ YouTube URL detected — fetching transcript...');

  const template = withVideoSlots(withPromptLanguage(ctx.youtubePrompt.trim() || ctx.langData['youtube.prompt.default'] || '', askerLocale()));
  const result = await raceAbort(fetchYoutubeVideo(text).catch(() => ({ title: '', transcript: '', ok: false })), ctx.signal);

  if (result.ok) {
    const logDone = fillTemplate(ctx.langData['youtube.log.done'] ?? '▶️ Transcript fetched ({{chars}} chars) — wrapping summary prompt...', { chars: String(result.transcript.length) });
    ctx.onLog(logDone);
    return {
      prompt: buildYoutubePrompt(template, {
        title: result.title || text,
        url: text,
        transcript: result.transcript,
      }),
      displayPrompt: text.trim(),
      title: result.title || undefined,
    };
  }

  ctx.onLog(ctx.langData['youtube.log.noTranscript'] ?? '▶️ No transcript available — handing the video URL to Gemini...');
  const note = ctx.langData['youtube.noTranscript']
    ?? '(No transcript/captions are available for this video. Please watch the video at the URL above and summarize it.)';
  return {
    prompt: buildYoutubePrompt(template, { title: result.title || text, url: text, transcript: note }),
    displayPrompt: text.trim(),
    forceProviderUrl: PROVIDER_URLS.gemini,
    title: result.title || undefined,
  };
}
