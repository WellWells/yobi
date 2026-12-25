import { setTimeout as sleep } from 'node:timers/promises';
import { load } from 'cheerio';
import { fetchAndParse, fetchRawResponse, fetchRawText, parseRssFeed, type RssFeedItem } from '../../urlParser';
import { feedItemKey, isFeedDocument } from '../../feedParse';
import { feedItemTitle, readFeed, RSS_BURST_CAP } from './rssRead';
import { judgeFeedItems, parseSkipRules, type SkipJudge } from './feedSkip';
import { recordSkipped } from './feedSkipLog';
import type { SkippedArticle } from '../../../shared/feedSkip';
import { pageFetchLane, Semaphore } from '../lanes';
import { extractYoutubeVideoId, youtubeThumbnailUrl } from '../../youtubeTranscript';
import { sendLog } from '../../helpers';
import { FlowUserError } from '../userError';
import { BROWSER_STEP_TIMEOUT_MS, FlowAbortError, withStepTimeout } from '../runtime';
import { makeCheckpointStore } from '../checkpoint';
import { openSeenCache, readSeenEntries, type SeenCheckpoint } from '../seenCache';
import { keptItems, newsOf, withWaiting, type NewsSource } from './listNews';
import { CAPTIONS_WAIT_MS, hasCaptions } from './youtubeCaptionWait';
import { YOUTUBE_SUBS_MAX_PER_RUN } from '../../../shared/flowFeedCaps';

export { buildYoutubeEnvelope, execYoutube } from './youtube';

const rssCheckpoints = makeCheckpointStore<SeenCheckpoint>('rss');

interface LegacyLinks {
  origin: string;
  byLink: Map<string, string>;
}

function pushResolved(
  items: Array<{ title: string; link: string }>,
  title: string,
  rawLink: string,
  base: string,
  legacy?: LegacyLinks,
): void {
  if (!rawLink) return;
  try {
    const resolved = new URL(rawLink, base).href;
    if (!/^https?:\/\//i.test(resolved)) return;
    items.push({ title: title || resolved, link: resolved });
    if (!legacy?.origin) return;
    const old = new URL(rawLink, legacy.origin).href;
    if (old !== resolved) legacy.byLink.set(resolved, old);
  } catch {
  }
}

async function readStepFeed(url: string, timeoutMs: number, signal?: AbortSignal): ReturnType<typeof readFeed> {
  const read = new AbortController();
  try {
    return await withStepTimeout(readFeed(url, read.signal), timeoutMs, 'rss', () => read.abort(), signal);
  } catch (err) {
    const status = /^HTTP (\d{3})$/.exec(err instanceof Error ? err.message : '')?.[1];
    if (status) throw new FlowUserError('flow.error.rssHttp', { status }, `HTTP ${status}`);
    throw err;
  }
}

async function keptBySkipRules(
  keys: string[],
  byKey: Map<string, RssFeedItem>,
  rules: string[],
  judge: SkipJudge | undefined,
  stepId: string,
): Promise<string[]> {
  if (rules.length === 0 || keys.length === 0 || !judge) return keys;
  const items = keys.map((key) => byKey.get(key) ?? { link: key });
  const { verdicts, failedBatches, firstError } = await judgeFeedItems(items, rules, judge.ask, judge.locale);
  if (failedBatches > 0) sendLog(`⚠️ [Flow] RSS: could not judge ${failedBatches} batch(es) against the skip rules — handing those items on (${firstError})`);
  const at = new Date().toISOString();
  const skipped: SkippedArticle[] = [];
  const kept = keys.filter((_, i) => {
    const verdict = verdicts[i];
    if (!verdict?.skip || verdict.rule === undefined) return true;
    const entry: SkippedArticle = {
      title: feedItemTitle(items[i]),
      link: items[i].link.trim(),
      rule: verdict.rule,
      ruleText: rules[verdict.rule - 1],
      ...(verdict.reason ? { reason: verdict.reason } : {}),
      at,
    };
    skipped.push(entry);
    sendLog(`⏭️ [Flow] RSS: skipped "${entry.title}" — rule ${entry.rule}: ${entry.ruleText}${entry.reason ? ` (${entry.reason})` : ''} ${entry.link}`);
    return false;
  });
  sendLog(`📡 [Flow] RSS: skip rules kept ${kept.length} of ${keys.length}`);
  await recordSkipped(stepId, skipped).catch((err: unknown) => {
    sendLog(`⚠️ [Flow] RSS: could not record the skipped articles (${err instanceof Error ? err.message : String(err)})`);
  });
  return kept;
}

export async function execRss(
  config: Record<string, string>,
  stepId: string,
  judge?: SkipJudge,
  timeoutMs = BROWSER_STEP_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<string> {
  const url = (config.url ?? '').trim();
  if (!url) throw new FlowUserError('flow.error.requiredRssUrl', {}, 'The RSS step has no feed URL');

  if (config.fetchContent === 'true') {
    throw new FlowUserError(
      'flow.error.rssFetchContentRemoved',
      {},
      'The RSS "fetch linked content" option has been removed. Feed the RSS output into a loop and fetch each article with a browser step. See the "RSS Article Summary" template.',
    );
  }

  const FIRST_RUN_COUNT = 1;
  const BURST_CAP = RSS_BURST_CAP;

  sendLog(`📡 [Flow] RSS step — fetching feed: ${url}`);

  const { items: allItems } = await readStepFeed(url, timeoutMs, signal);

  if (allItems.length === 0) {
    sendLog('📡 [Flow] RSS: feed returned 0 items');
    return '[]';
  }

  const byKey = new Map<string, RssFeedItem>();
  for (const item of allItems) {
    const key = feedItemKey(item);
    if (key && !byKey.has(key)) byKey.set(key, item);
  }
  const feedKey = `rss-feed:${url}`;
  const cache = await openSeenCache(rssCheckpoints, stepId);
  for (const [key, item] of cache.waiting<RssFeedItem>(feedKey)) if (!byKey.has(key)) byKey.set(key, item);
  const keys = [...byKey.keys()];
  const isFresh = (key: string): boolean => !cache.isKnown(key) && !cache.isKnown(byKey.get(key)?.link ?? key);
  const freshSet = new Set(keys.filter(isFresh));
  const newFeed = !cache.lapsed && !cache.isKnown(feedKey) && keys.every((key) => freshSet.has(key));

  let newKeys = keys.filter((key) => freshSet.has(key));
  let deferred: string[] = [];
  if (cache.isFirstRun || newFeed) {
    sendLog(`📡 [Flow] RSS: ${cache.isFirstRun ? 'first run' : 'new feed address'} — seeding the checkpoint, returning the latest ${FIRST_RUN_COUNT} item`);
    newKeys = keys.slice(0, FIRST_RUN_COUNT);
  } else {
    const recent = newKeys.filter((key) => {
      if (cache.isWaiting(key)) return true;
      const published = Date.parse(byKey.get(key)?.pubDate ?? '');
      return !Number.isFinite(published) || published >= cache.newSince;
    });
    if (recent.length < newKeys.length) {
      sendLog(`📡 [Flow] RSS: ${newKeys.length - recent.length} unseen item(s) published before the seen window — dropped`);
    }
    newKeys = recent;
    if (newKeys.length > BURST_CAP) {
      sendLog(`📡 [Flow] RSS: burst of ${newKeys.length} — returning the newest ${BURST_CAP} unseen, the rest next run`);
      deferred = newKeys.slice(BURST_CAP);
      newKeys = newKeys.slice(0, BURST_CAP);
    } else {
      sendLog(`📡 [Flow] RSS: found ${newKeys.length} new items since checkpoint`);
    }
  }
  newKeys = await keptBySkipRules(newKeys, byKey, parseSkipRules(config.skip), judge, stepId);
  const linkOf = new Map(newKeys.map((key) => [key, byKey.get(key)?.link ?? key]));
  const keep = new Map([...newKeys, ...deferred].flatMap((key) => {
    const item = byKey.get(key);
    return item ? [[key, { source: feedKey, item }] as const] : [];
  }));
  await cache.commit({ observed: [feedKey, ...keys], handed: newKeys, deferred, linkOf, keep });

  if (newKeys.length === 0) return '[]';

  const items = newKeys.map((key) => {
    const item = byKey.get(key);
    return { title: item ? feedItemTitle(item) : key, link: item?.link.trim() ?? key };
  });
  return JSON.stringify(items);
}

const scraperCheckpoints = makeCheckpointStore<SeenCheckpoint>('scraper');

const SCRAPER_MAX_HTML_CHARS = 2_000_000;

function documentBase(baseHref: string | undefined, pageUrl: string): string {
  if (!baseHref) return pageUrl;
  try {
    const resolved = new URL(baseHref, pageUrl).href;
    return /^https?:\/\//i.test(resolved) ? resolved : pageUrl;
  } catch {
    return pageUrl;
  }
}

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

async function legacySeenLinks(stepId: string, byLink: Map<string, string>): Promise<Set<string>> {
  if (byLink.size === 0) return new Set();
  const prev = readSeenEntries(await scraperCheckpoints.load(stepId), new Date().toISOString());
  const seen = new Set(prev.map((entry) => entry.link));
  return new Set([...byLink].filter(([, old]) => seen.has(old)).map(([link]) => link));
}

export async function execScraper(
  config: Record<string, string>,
  stepId: string,
): Promise<string> {
  const url = (config.url ?? '').trim();
  const itemSel = (config.itemSelector ?? '').trim();
  const titleSel = (config.titleSelector ?? '').trim();
  const linkSel = (config.linkSelector ?? '').trim();
  if (!url) throw new FlowUserError('flow.error.requiredScraperUrl', {}, 'The scraper step has no page address');
  if (!titleSel && !linkSel) throw new FlowUserError('flow.error.requiredScraperSelector', {}, 'The scraper step has neither a title nor a link selector');

  sendLog(`🔍 [Flow] Web Scraper step — fetching page: ${url}`);
  const result = await pageFetchLane.runExclusive(() => fetchAndParse(url, { rawHtml: true, maxChars: SCRAPER_MAX_HTML_CHARS }));
  const html = result.cleanedText;

  const $ = load(`<html>${html}</html>`);
  const docBase = documentBase($('base[href]').first().attr('href'), result.url || url);
  const legacy: LegacyLinks = { origin: originOf(url), byLink: new Map() };

  const items: Array<{ title: string; link: string }> = [];

  if (itemSel) {
    const within = (row: ReturnType<typeof $>, sel: string): ReturnType<typeof $> =>
      (row.is(sel) ? row : row.find(sel).first());

    $(itemSel).each((_, el) => {
      const $el = $(el);
      const title = titleSel ? within($el, titleSel).text().trim() : $el.text().trim();
      let rawLink = '';
      if (linkSel) {
        const linkEl = within($el, linkSel);
        rawLink = linkEl.attr('href') ?? linkEl.text().trim();
      } else {
        rawLink = $el.attr('href') ?? '';
      }

      pushResolved(items, title, rawLink, docBase, legacy);
    });
  } else if (titleSel && linkSel) {
    const titleEls = $(titleSel).toArray();
    const paired = titleEls.map((tEl) => {
      const $t = $(tEl);
      let rawLink = '';
      let $node = $t;
      for (let depth = 0; depth < 8 && $node.length; depth++) {
        if ($node.is(linkSel)) { rawLink = $node.attr('href') ?? $node.text().trim(); break; }
        const $link = $node.find(linkSel).first();
        if ($link.length) { rawLink = $link.attr('href') ?? $link.text().trim(); break; }
        $node = $node.parent();
      }
      return { title: $t.text().trim(), link: rawLink };
    });

    const resolvedLinks = paired.map((p) => p.link).filter(Boolean);
    const degenerate = resolvedLinks.length > 1 && new Set(resolvedLinks).size < resolvedLinks.length;

    if (degenerate) {
      const linkEls = $(linkSel).toArray();
      titleEls.forEach((tEl, i) => {
        const $link = linkEls[i] ? $(linkEls[i]) : null;
        const rawLink = $link ? ($link.attr('href') ?? $link.text().trim()) : '';
        pushResolved(items, $(tEl).text().trim(), rawLink, docBase, legacy);
      });
    } else {
      for (const p of paired) pushResolved(items, p.title, p.link, docBase, legacy);
    }
  } else if (linkSel) {
    $(linkSel).each((_, el) => {
      const $el = $(el);
      const rawLink = $el.attr('href') ?? $el.text().trim();
      pushResolved(items, $el.text().trim(), rawLink, docBase, legacy);
    });
  }

  sendLog(`🔍 [Flow] Scraper: Found ${items.length} total items on page`);

  if (items.length === 0) {
    return '[]';
  }

  const seenAsLegacy = await legacySeenLinks(stepId, legacy.byLink);
  const cache = await openSeenCache(scraperCheckpoints, stepId);
  const pageKey = `scraper-page:${url}`;
  items.push(...cache.waiting<{ title: string; link: string }>(pageKey).values());
  const pageLinks = items.map((item) => item.link);
  const freshSet = new Set(cache.freshOf(pageLinks).filter((link) => !seenAsLegacy.has(link)));
  const taken = new Set<string>();
  const newItems = items.filter((item) => {
    const link = item.link.trim();
    if (!freshSet.has(link) || taken.has(link)) return false;
    taken.add(link);
    return true;
  });

  const parsedMax = parseInt(config.maxItems ?? '', 10);
  const INITIAL_FETCH_COUNT = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 5;
  const itemsToReturn = newItems.slice(0, INITIAL_FETCH_COUNT);
  const deferred = cache.isFirstRun ? [] : newItems.slice(INITIAL_FETCH_COUNT).map((item) => item.link);
  const keep = keptItems(newItems, () => pageKey, (item) => item.link);
  await cache.commit({ observed: pageLinks, handed: itemsToReturn.map((item) => item.link), deferred, keep });

  if (cache.isFirstRun) {
    sendLog(`🔍 [Flow] Scraper: First run — returning ${itemsToReturn.length} latest items`);
  } else {
    sendLog(`🔍 [Flow] Scraper: Found ${itemsToReturn.length} new items out of ${newItems.length} total unseen items`);
  }

  return JSON.stringify(itemsToReturn);
}

const ytSubsCheckpoints = makeCheckpointStore<SeenCheckpoint>('youtube_subs');

const YT_RSS_BASE = 'https://www.youtube.com/feeds/videos.xml?channel_id=';

const YT_SUBS_CONCURRENCY = 5;
const CAPTION_CHECKS_AT_ONCE = 2;

interface KeptFeed {
  url: string;
  at: string;
}

interface ChannelFeedCheckpoint {
  feeds: Record<string, KeptFeed | string>;
  updatedAt?: string;
}

const ytChannelCheckpoints = makeCheckpointStore<ChannelFeedCheckpoint>('youtube_channels');

const CHANNEL_FEED_TTL_MS = 30 * 86_400_000;

function readChannelFeeds(raw: unknown, nowMs: number): Record<string, KeptFeed> {
  const saved = raw as ChannelFeedCheckpoint | null;
  if (!saved?.feeds || typeof saved.feeds !== 'object') return {};

  const out: Record<string, KeptFeed> = {};
  for (const [entry, kept] of Object.entries(saved.feeds)) {
    const feed = typeof kept === 'string' ? { url: kept, at: saved.updatedAt ?? '' } : kept;
    if (feed?.url && nowMs - Date.parse(feed.at) <= CHANNEL_FEED_TTL_MS) out[entry] = feed;
  }
  return out;
}

interface ChannelFetch {
  entry: string;
  feedUrl?: string;
  latest?: RssFeedItem[];
  logs: string[];
}

type FeedAnswer = { items: RssFeedItem[] } | { problem: string; gone: boolean; passing?: boolean };

const FEED_AGAIN_AFTER_MS = [1_000, 3_000, 8_000];

async function readChannelFeed(feedUrl: string, signal: AbortSignal | undefined): Promise<FeedAnswer> {
  let answer = await readChannelFeedOnce(feedUrl, signal);
  for (const pause of FEED_AGAIN_AFTER_MS) {
    if (!('problem' in answer) || !answer.passing) break;
    await sleep(pause, undefined, { signal }).catch(() => undefined);
    if (signal?.aborted) break;
    answer = await readChannelFeedOnce(feedUrl, signal);
  }
  return answer;
}

async function readChannelFeedOnce(feedUrl: string, signal: AbortSignal | undefined): Promise<FeedAnswer> {
  try {
    const { text, status } = await fetchRawResponse(feedUrl, { signal });
    const items = parseRssFeed(text);
    if (items.length > 0 || (status < 400 && isFeedDocument(text))) return { items };
    return { problem: status >= 400 ? `HTTP ${status}` : 'the answer is not a feed', gone: status === 404 || status === 410, passing: status >= 500 };
  } catch (err) {
    return { problem: err instanceof Error ? err.message : String(err), gone: false };
  }
}

function isYoutubeShort(link: string): boolean {
  return /\/shorts\//i.test(link);
}

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

function describeVideo(v: RssFeedItem, nowMs: number): string {
  const id = extractYoutubeVideoId(v.link) ?? v.link;
  const published = v.pubDate ? Date.parse(v.pubDate) : Number.NaN;
  if (!Number.isFinite(published)) return `"${v.title ?? ''}" (${id}, no publish date)`;
  const ageMs = nowMs - published;
  const age = ageMs < HOUR_MS
    ? `${Math.max(0, Math.round(ageMs / 60_000))} min ago`
    : ageMs < 2 * DAY_MS ? `${Math.round(ageMs / HOUR_MS)} h ago` : `${Math.round(ageMs / DAY_MS)} days ago`;
  const local = new Date(published).toLocaleString('sv-SE', { hour12: false }).slice(0, 16);
  return `"${v.title ?? ''}" (${id}, published ${local}, ${age})`;
}

function sortByPubDateDesc(items: RssFeedItem[]): RssFeedItem[] {
  return [...items].sort((a, b) => {
    const ta = a.pubDate ? Date.parse(a.pubDate) : 0;
    const tb = b.pubDate ? Date.parse(b.pubDate) : 0;
    return tb - ta;
  });
}

function feedUrlFromEntry(raw: string): string | null {
  if (/feeds\/videos\.xml/i.test(raw)) return raw;

  const channelIdInUrl = raw.match(/channel\/(UC[\w-]+)/);
  if (channelIdInUrl) return `${YT_RSS_BASE}${channelIdInUrl[1]}`;

  if (/^UC[\w-]{20,}$/.test(raw)) return `${YT_RSS_BASE}${raw}`;

  return null;
}

function channelIdFromPage(html: string): string | null {
  const patterns = [
    /<link\s+rel="canonical"\s+href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]+)"/i,
    /"externalId"\s*:\s*"(UC[\w-]+)"/,
    /<meta\s+itemprop="(?:channelId|identifier)"\s+content="(UC[\w-]+)"/i,
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) return match[1];
  }
  return null;
}

async function resolveFeedFromChannelPage(
  entry: string,
  onLog: (message: string) => void,
  signal: AbortSignal | undefined,
): Promise<string | null> {
  const pageUrl = /^https?:\/\//i.test(entry)
    ? entry
    : `https://www.youtube.com/${entry.startsWith('@') ? entry : `@${entry}`}`;

  let html: string;
  try {
    html = await fetchRawText(pageUrl, { signal });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    onLog(`📺 [Flow] YT Subs: failed to load channel page ${pageUrl}: ${msg}`);
    return null;
  }

  const $ = load(html);
  const rssHref = $('link[rel="alternate"][type="application/rss+xml"]').attr('href');
  if (rssHref && /feeds\/videos\.xml/i.test(rssHref)) return rssHref;

  const channelId = channelIdFromPage(html);
  if (channelId) return `${YT_RSS_BASE}${channelId}`;

  onLog(`📺 [Flow] YT Subs: could not resolve an RSS feed for ${pageUrl}`);
  return null;
}

export async function execYoutubeSubs(
  config: Record<string, string>,
  stepId: string,
  signal?: AbortSignal,
): Promise<string> {
  const MAX_NEW_PER_RUN = YOUTUBE_SUBS_MAX_PER_RUN;

  const channels = (config.channels ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (channels.length === 0) throw new FlowUserError('flow.error.requiredYoutubeChannels', {}, 'YT Subs: no channels to read');

  const perChannel = Math.max(1, parseInt(config.perChannel ?? '3', 10) || 3);
  const skipShorts = config.skipShorts !== 'false';
  const waitCaptions = config.waitCaptions === 'true';
  sendLog(`📺 [Flow] YouTube Subscriptions step — ${channels.length} channel(s), latest ${perChannel} each${skipShorts ? ' (Shorts excluded)' : ''}`);

  const nowIso = new Date().toISOString();
  const now = Date.parse(nowIso);
  const cache = await openSeenCache(ytSubsCheckpoints, stepId);
  const windowDays = Math.round((now - cache.newSince) / DAY_MS);

  const emitted: RssFeedItem[] = [];
  const allKeys: string[] = [];
  const held: RssFeedItem[] = [];
  const channelOf = new Map<string, string>();

  const isFresh = (v: RssFeedItem): boolean =>
    !v.pubDate || Date.parse(v.pubDate) >= cache.newSince;

  let feedsRead = true;
  const cachedFeeds = readChannelFeeds(await ytChannelCheckpoints.load(stepId).catch(() => { feedsRead = false; return null; }), now);
  const learnedFeeds: Record<string, KeptFeed> = {};

  const gate = new Semaphore(YT_SUBS_CONCURRENCY);
  const readChannel = async (entry: string): Promise<ChannelFetch> => {
    if (signal?.aborted) throw new FlowAbortError();
    const logs: string[] = [];
    const lookUp = (): Promise<string | null> => resolveFeedFromChannelPage(entry, (message) => logs.push(message), signal);
    const known = feedUrlFromEntry(entry) ?? cachedFeeds[entry]?.url;
    let feedUrl = known ?? await lookUp();
    if (!feedUrl) return { entry, logs };

    let answer = await readChannelFeed(feedUrl, signal);
    if ('problem' in answer && answer.gone && feedUrl === cachedFeeds[entry]?.url) {
      const found = await lookUp();
      if (found && found !== feedUrl) {
        feedUrl = found;
        answer = await readChannelFeed(found, signal);
      }
    }
    if ('problem' in answer) {
      logs.push(`📺 [Flow] YT Subs: failed to read feed for ${entry}: ${answer.problem}`);
      return { entry, feedUrl, logs };
    }
    if (feedUrl !== known) learnedFeeds[entry] = { url: feedUrl, at: nowIso };
    const videos = answer.items.filter((item) => !skipShorts || !isYoutubeShort(item.link));
    return { entry, feedUrl, latest: sortByPubDateDesc(videos), logs };
  };
  const reading = Promise.all(channels.map((entry) => gate.runExclusive(() => readChannel(entry), signal)));
  const fetched = await reading.catch((err: unknown) => { throw signal?.aborted ? new FlowAbortError() : err; });
  if (signal?.aborted) throw new FlowAbortError();

  if (feedsRead && Object.keys(learnedFeeds).length > 0) {
    await ytChannelCheckpoints.save(stepId, { feeds: { ...cachedFeeds, ...learnedFeeds } });
    if (signal?.aborted) throw new FlowAbortError();
  }

  for (const { logs } of fetched) for (const line of logs) sendLog(line);
  if (fetched.every(({ latest }) => !latest)) {
    throw new FlowUserError('flow.error.ytSubsUnreadable', {}, 'YT Subs: none of the listed channels could be read');
  }

  const unread: string[] = [];
  const withNews = fetched.map(({ entry, feedUrl, latest }) => {
    if (!feedUrl) return null;
    if (!latest) {
      unread.push(feedUrl);
      return null;
    }
    const source: NewsSource<RssFeedItem> = {
      key: feedUrl, limit: perChannel, linkOf: (v) => v.link, timeOf: (v) => Date.parse(v.pubDate ?? ''),
    };
    const videos = withWaiting(latest, cache, source);
    if (videos.length === 0) {
      unread.push(feedUrl);
      return null;
    }

    allKeys.push(feedUrl, ...videos.map((v) => v.link));
    for (const v of videos) channelOf.set(v.link, feedUrl);

    if (!cache.isKnown(feedUrl) && !cache.lapsed) {
      if (isFresh(videos[0])) {
        sendLog(`📺 [Flow] YT Subs: ${entry} — new channel, seeding latest 1: ${describeVideo(videos[0], now)}`);
        return { entry, fresh: [videos[0]] };
      }
      sendLog(`📺 [Flow] YT Subs: ${entry} — new channel, latest upload ${describeVideo(videos[0], now)} is older than ${windowDays} days — seeding none`);
      return null;
    }
    const unseen = newsOf(videos, cache, source);
    const isDue = (v: RssFeedItem): boolean => isFresh(v) || cache.isWaiting(v.link);
    const fresh = unseen.filter(isDue);
    sendLog(`📺 [Flow] YT Subs: ${entry} — ${fresh.length} new video(s)`);
    for (const v of fresh) sendLog(`📺 [Flow] YT Subs: ${entry} — new: ${describeVideo(v, now)}`);
    for (const v of unseen.filter((u) => !isDue(u))) {
      sendLog(`📺 [Flow] YT Subs: ${entry} — skipped ${describeVideo(v, now)}: older than ${windowDays} days`);
    }
    return { entry, fresh };
  });

  const withoutCaptions = new Set<string>();
  if (waitCaptions) {
    const recent = withNews.flatMap((channel) => channel?.fresh ?? []).filter((v) => now - Date.parse(v.pubDate ?? '') < CAPTIONS_WAIT_MS);
    const ask = new Semaphore(CAPTION_CHECKS_AT_ONCE);
    await Promise.all(recent.map((v) => ask.runExclusive(async () => {
      if (signal?.aborted) return;
      const has = await hasCaptions(v.link, signal);
      if (has === false || (has === null && cache.isWaiting(v.link))) withoutCaptions.add(v.link);
    })));
    if (signal?.aborted) throw new FlowAbortError();
  }

  for (const channel of withNews) {
    let taken = 0;
    for (const v of channel?.fresh ?? []) {
      if (withoutCaptions.has(v.link)) {
        sendLog(`📺 [Flow] YT Subs: held until its captions are there: ${describeVideo(v, now)}`);
        held.push(v);
      } else if (taken >= perChannel) {
        sendLog(`📺 [Flow] YT Subs: held for the next run, ${channel!.entry} is at ${perChannel}: ${describeVideo(v, now)}`);
        held.push(v);
      } else {
        emitted.push(v);
        taken += 1;
      }
    }
  }

  const byLink = new Map<string, RssFeedItem>();
  for (const v of sortByPubDateDesc(emitted)) {
    if (!byLink.has(v.link)) byLink.set(v.link, v);
  }
  let out = [...byLink.values()];
  if (out.length > MAX_NEW_PER_RUN) {
    sendLog(`📺 [Flow] YT Subs: capping to the latest ${MAX_NEW_PER_RUN} new video(s)`);
    const over = out.slice(MAX_NEW_PER_RUN);
    for (const v of over) sendLog(`📺 [Flow] YT Subs: held for the next run by the cap: ${describeVideo(v, now)}`);
    held.push(...over);
    out = out.slice(0, MAX_NEW_PER_RUN);
  }
  if (allKeys.length > 0) {
    const waits = sortByPubDateDesc(held);
    await cache.commit({
      observed: allKeys, handed: out.map((v) => v.link), deferred: waits.map((v) => v.link), unread,
      keep: keptItems([...out, ...waits], (v) => channelOf.get(v.link) ?? '', (v) => v.link),
    });
  }

  if (out.length === 0) {
    sendLog('📺 [Flow] YT Subs: no new videos since last run');
    return '[]';
  }
  sendLog(`📺 [Flow] YT Subs: returning ${out.length} video(s)`);

  return JSON.stringify(
    out.map((v) => ({ title: v.title ?? '', link: v.link, image: youtubeThumbnailUrl(v.link) })),
  );
}
