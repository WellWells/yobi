import { load } from 'cheerio';
import { PROVIDER_URLS } from '../shared/types';
import type { FeedCandidate } from '../shared/types';
import { isHttpUrl } from '../shared/webUrl';
import { pictureLinkOf } from '../shared/pictureLink';
import { loadPageHtml, loadPageResult, fetchRawText, fetchRawResponse, ensureHttpScheme } from './pageLoader';
import type { PageLoadResult } from './pageLoader';
import { runParserBlocks, runCssSelector, parseRssFeed, extractFeedLinks } from './parserBlocks';
import type { ParserBlock, ParserBlockType, RssFeedItem } from './parserBlocks';
import { isYoutubeUrl, fetchYoutubeVideo } from './youtubeTranscript';
import { isPlaceLink, splitMapsQuestion } from './mapQuestion';
import { resolveMapsPrompt } from './mapUrlPrompt';
import { resolveAgodaPrompt, splitAgodaQuestion } from './agodaUrlPrompt';
import { isAgodaHotelUrl } from './agodaReviews';
import { mapsLinksRecognized } from './linkRecognition';
import type { MapPlaceRef } from '../shared/conversationDoc';
import { withVideoSlots } from '../shared/youtubePrompt';
import { fillTemplate } from '../shared/fillTemplate';
import { fenceUntrusted } from '../shared/promptFencing';
import { withPromptLanguage } from '../shared/promptLanguage';
import { config } from './config';
import { isVerificationWall, VerificationWallError } from './net/verificationWall';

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

  let raw: string;
  try {
    raw = await fetchRawText(trimmed);
  } catch {
    return probeCommonFeedPaths(trimmed);
  }

  if (parseRssFeed(raw, trimmed).length > 0) {
    return [{ url: trimmed, title: feedTitle(raw) }];
  }

  const declared = extractFeedLinks(raw, trimmed);
  if (declared.length > 0) return declared;

  return probeCommonFeedPaths(trimmed);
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
    return rawHtmlOf(await loadPageResult(url), url, options.maxChars);
  }

  const html = await loadPageHtml(url);

  if (options?.parserBlocks && options.parserBlocks.length > 0) {
    const parserOutput = runParserBlocks(html, url, options.parserBlocks, options?.xmlMode);
    return { title: url, url, cleanedText: parserOutput, truncated: false };
  }

  if (options?.xmlMode) {
    const raw = html.length > MAX_CONTENT_CHARS ? html.slice(0, MAX_CONTENT_CHARS) : html;
    return { title: url, url, cleanedText: raw, truncated: html.length > MAX_CONTENT_CHARS };
  }

  const parsed = options?.bodyText ? bodyTextOf(html, url) : parseHtml(html, url);
  // A wall's text is not the page: the reader skips it (`net/verificationWall.ts`).
  if (isVerificationWall(html, parsed.cleanedText.length)) throw new VerificationWallError(url);
  return parsed;
}

// `url` is the address the page was served from (after redirects), so callers can
// resolve the page's relative links against the right document.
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

function bodyTextOf(html: string, sourceUrl: string): UrlParseResult {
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
  /**
   * A thread: its replies are content, so the text comes from `<main>` or the body, never the
   * first `<article>` — on forums that mark each post up as one (Discourse, XenForo) that is the
   * opening post alone.
   */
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

  // Indented markup leaves lines holding one space; left in, they kept `\n{3,}` from collapsing
  // and a long thread would spend hundreds of its characters on blank lines.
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
  /** Where the prompt will be sent; fetched content is fitted to this model's input limit. */
  targetUrl: string;
  /** A provider explicitly named for this request wins over link analysis settings. */
  preserveTarget?: boolean;
  onLog: (msg: string) => void;
  /**
   * Reads an Agoda hotel link's reviews (alone or with a question) instead of its page. Desktop
   * chat and the hotkey only: a bot or /agent run leaves it off and gets today's page read.
   */
  hotelReviews?: boolean;
  /** A run's Stop, for the page read: it can take half a minute. */
  signal?: AbortSignal;
  /**
   * The caller sends a picture with the prompt (its model takes one more): a link that is a
   * picture comes back as `picture`, the caller's file to send and then delete.
   */
  pictures?: boolean;
}

export interface ResolvedPrompt {
  prompt: string;
  forceProviderUrl?: string;
  title?: string;
  displayPrompt?: string;
  /** The Maps place the prompt carries reviews of. */
  map?: MapPlaceRef;
  /** A bare Maps link's place photos (no size suffix), downloaded by `startPlacePhotos` while the model answers. */
  placePhotos?: string[];
  /** The picture a picture link was, saved in the bots' scratch folder for the prompt to carry. */
  picture?: string;
}

/**
 * Whether the provider `resolveUrlPrompt` chose is the only one that can take this prompt: a video
 * without captions needs Gemini to watch it. A Maps analysis model is a preference, so a send that
 * gets no answer there may still move on to another provider like any other.
 */
export function pinsProvider(resolved: ResolvedPrompt): boolean {
  return Boolean(resolved.forceProviderUrl) && !resolved.map;
}

export async function resolveUrlPrompt(text: string, ctx: UrlPromptContext): Promise<ResolvedPrompt> {
  // Maps switched off in Settings: its link is any other link, fetched as a page, and a question
  // around it is just words. Every caller (chat, hotkey, agent, bots) comes through here.
  const maps = mapsLinksRecognized();
  if (!isSingleUrl(text)) {
    const asked = maps ? splitMapsQuestion(text) : null;
    if (asked) return await resolveMapsPrompt(asked.url, asked.question, ctx) ?? { prompt: text };
    const hotel = ctx.hotelReviews ? splitAgodaQuestion(text) : null;
    if (hotel) return await resolveAgodaPrompt(hotel.url, hotel.question, ctx) ?? { prompt: text };
    return { prompt: text };
  }

  if (isYoutubeUrl(text)) return resolveYoutubePrompt(text, ctx);

  if (maps && isPlaceLink(text)) {
    const maps = await resolveMapsPrompt(text.trim(), '', ctx);
    if (maps) return maps;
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
    const parsed = await readLinkedPage(text.trim(), ctx.signal) ?? await fetchAndParse(text);
    const promptTemplate = ctx.langData['urlParser.prompt'] ?? '';
    // Only a truncated page carries the "say it is incomplete" request. Asking the model to judge
    // truncation on every page made it add "no truncation found" notes to complete summaries.
    const truncatedLabel = ctx.langData['urlParser.truncated']
      ?? '(The page was too long and the rest was not sent. End the summary with a note that it is incomplete.)';
    const prompt = buildUrlAnalysisPrompt(parsed, promptTemplate, truncatedLabel);
    const logDone = fillTemplate(ctx.langData['urlParser.log.done'] ?? '🔗 Fetched {{chars}} chars — wrapping analysis prompt...', { chars: String(parsed.cleanedText.length) });
    ctx.onLog(logDone);
    // The record shows the link as typed; the summary template and page text go to the model only.
    return { prompt, displayPrompt: text.trim() };
  } catch (err) {
    if (ctx.signal?.aborted) throw err;
    const errMsg = err instanceof Error ? err.message : String(err);
    const logError = fillTemplate(ctx.langData['urlParser.log.error'] ?? '❌ URL fetch failed: {{error}} (sending raw URL instead)', { error: errMsg });
    ctx.onLog(logError);
    return { prompt: text };
  }
}

/** The picture a link names, for the model to see; null to read the link as a page. Loaded on the first picture link. */
async function resolvePictureLink(link: string, ctx: UrlPromptContext): Promise<ResolvedPrompt | null> {
  const { buildPictureLinkPrompt, fetchLinkedPicture } = await import('./pageRead/linkedPicture');
  const picture = await fetchLinkedPicture(link, ctx.signal, ctx.onLog);
  return picture ? { prompt: buildPictureLinkPrompt(link, config.locale), displayPrompt: link, picture } : null;
}

/** The text alone, or null to read the page the usual way. Loaded on the first pasted link. */
async function readLinkedPage(link: string, signal?: AbortSignal): Promise<UrlParseResult | null> {
  return (await import('./pageRead/pageUrlPrompt')).pagePromptFor(link, signal);
}

async function resolveYoutubePrompt(text: string, ctx: UrlPromptContext): Promise<ResolvedPrompt> {
  ctx.onLog(ctx.langData['youtube.log.fetching'] ?? '▶️ YouTube URL detected — fetching transcript...');

  const template = withVideoSlots(withPromptLanguage(ctx.youtubePrompt.trim() || ctx.langData['youtube.prompt.default'] || '', config.locale));
  const result = await fetchYoutubeVideo(text).catch(() => ({ title: '', transcript: '', ok: false }));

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
