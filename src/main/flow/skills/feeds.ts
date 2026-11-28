import { load } from 'cheerio';
import { fetchAndParse, fetchRawText, parseRssFeed, type RssFeedItem } from '../../urlParser';
import { feedItemKey } from '../../feedParse';
import { feedItemTitle, readFeed, RSS_BURST_CAP } from './rssRead';
import { judgeFeedItems, parseSkipRules, type SkipJudge } from './feedSkip';
import { recordSkipped } from './feedSkipLog';
import type { SkippedArticle } from '../../../shared/feedSkip';
import { pageFetchLane, Semaphore } from '../lanes';
import { extractYoutubeVideoId, youtubeThumbnailUrl } from '../../youtubeTranscript';
import { sendLog } from '../../helpers';
import { FlowUserError } from '../userError';
import { BROWSER_STEP_TIMEOUT_MS, withStepTimeout } from '../runtime';
import { makeCheckpointStore } from '../checkpoint';
import { cacheWindowMs, openSeenCache, readSeenEntries, type SeenCheckpoint } from '../seenCache';
import { YOUTUBE_SUBS_MAX_PER_RUN } from '../../../shared/flowFeedCaps';

export { buildYoutubeEnvelope, execYoutube } from './youtube';

const rssCheckpoints = makeCheckpointStore<SeenCheckpoint>('rss');

/** Legacy link forms (resolved against the configured URL's origin), keyed by the current form. */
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

/**
 * The step's read of its feed, bounded by the step's timeout and stopped with the run; an error
 * status reaches the run panel in the user's language.
 */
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

/**
 * The keys the skip rules let through, in order. No rules, nothing new, or no model to ask: all of
 * them. Each skipped article is logged with the rule it matched; a failed judgement keeps its items.
 */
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
  // The record is for looking back; failing to write it must not cost the run its articles.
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

  // An article is its feed id (<guid>, <id>), else its link, as feed readers key it: a feed that
  // rewrites its links (tracking parameters, a new host) does not re-send what it already sent.
  const byKey = new Map<string, RssFeedItem>();
  for (const item of allItems) {
    const key = feedItemKey(item);
    if (key && !byKey.has(key)) byKey.set(key, item);
  }
  const keys = [...byKey.keys()];
  // The address is a seen key of its own (as ptt_board's query): another feed in the same step
  // seeds like a first run instead of handing on five of its old articles. A record from before
  // the address was kept, already holding this feed's articles, is the same feed.
  const feedKey = `rss-feed:${url}`;
  const cache = await openSeenCache(rssCheckpoints, stepId);
  // A record from before ids were kept holds links: an article seen there by its link is seen.
  const isFresh = (key: string): boolean => !cache.isKnown(key) && !cache.isKnown(byKey.get(key)?.link ?? key);
  const freshSet = new Set(keys.filter(isFresh));
  // A record that only expired (a weekly schedule, the app closed for a week) is the same feed:
  // its recent articles are new, and the window check below drops the older ones.
  const newFeed = !cache.lapsed && !cache.isKnown(feedKey) && keys.every((key) => freshSet.has(key));

  let newKeys = keys.filter((key) => freshSet.has(key));
  // Over the burst cap: left new, so the next run hands them on instead of losing them.
  let deferred: string[] = [];
  if (cache.isFirstRun || newFeed) {
    sendLog(`📡 [Flow] RSS: ${cache.isFirstRun ? 'first run' : 'new feed address'} — seeding the checkpoint, returning the latest ${FIRST_RUN_COUNT} item`);
    newKeys = keys.slice(0, FIRST_RUN_COUNT);
  } else {
    // An article published before the seen window may be unseen only because its entry expired
    // (a weekly schedule): it is not new.
    const oldest = Date.now() - cacheWindowMs(undefined);
    const recent = newKeys.filter((key) => {
      const published = Date.parse(byKey.get(key)?.pubDate ?? '');
      return !Number.isFinite(published) || published >= oldest;
    });
    if (recent.length < newKeys.length) {
      sendLog(`📡 [Flow] RSS: ${newKeys.length - recent.length} unseen item(s) published before the seen window — dropped`);
    }
    newKeys = recent;
    if (newKeys.length > BURST_CAP) {
      sendLog(`📡 [Flow] RSS: burst of ${newKeys.length} — returning the first ${BURST_CAP} unseen in feed order, the rest next run`);
      deferred = newKeys.slice(BURST_CAP);
      newKeys = newKeys.slice(0, BURST_CAP);
    } else {
      sendLog(`📡 [Flow] RSS: found ${newKeys.length} new items since checkpoint`);
    }
  }
  // Skipped ones stay observed but are not handed on: seen, as if a run had gone through them.
  newKeys = await keptBySkipRules(newKeys, byKey, parseSkipRules(config.skip), judge, stepId);
  const linkOf = new Map(newKeys.map((key) => [key, byKey.get(key)?.link ?? key]));
  await cache.commit({ observed: [feedKey, ...keys], handed: newKeys, deferred, linkOf });

  if (newKeys.length === 0) return '[]';

  const items = newKeys.map((key) => {
    const item = byKey.get(key);
    return { title: item ? feedItemTitle(item) : key, link: item?.link.trim() ?? key };
  });
  return JSON.stringify(items);
}

const scraperCheckpoints = makeCheckpointStore<SeenCheckpoint>('scraper');

const SCRAPER_MAX_HTML_CHARS = 2_000_000;

// Relative hrefs resolve like a browser: against the page's <base href> when it is a
// usable http(s) URL, otherwise against the full page URL (not its origin, which would
// turn `post.html` under /news/ into /post.html and drop the path from `?id=3`).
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

// Legacy checkpoints hold links resolved against the configured URL's origin; an item seen in that
// form was already delivered and must not be sent again (reconciling rewrites it in the current form).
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
  const url = config.url ?? '';
  if (!url) return '[]';

  sendLog(`🔍 [Flow] Web Scraper step — fetching page: ${url}`);
  const result = await pageFetchLane.runExclusive(() => fetchAndParse(url, { rawHtml: true, maxChars: SCRAPER_MAX_HTML_CHARS }));
  const html = result.cleanedText;

  const $ = load(`<html>${html}</html>`);
  // The fetch reports the address the page was served from (after redirects such as
  // /news -> /news/); relative links belong to that document, not the configured URL.
  const docBase = documentBase($('base[href]').first().attr('href'), result.url || url);
  const legacy: LegacyLinks = { origin: originOf(url), byLink: new Map() };

  const items: Array<{ title: string; link: string }> = [];

  const itemSel = (config.itemSelector ?? '').trim();
  const titleSel = (config.titleSelector ?? '').trim();
  const linkSel = (config.linkSelector ?? '').trim();

  if (!titleSel && !linkSel) {
    sendLog(`⚠️ [Flow] Scraper: Both titleSelector and linkSelector are empty!`);
    return '[]';
  }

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
  const pageLinks = items.map((item) => item.link);
  const freshSet = new Set(cache.freshOf(pageLinks).filter((link) => !seenAsLegacy.has(link)));
  const newItems = items.filter((item) => freshSet.has(item.link.trim()));

  const parsedMax = parseInt(config.maxItems ?? '', 10);
  const INITIAL_FETCH_COUNT = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 5;
  const itemsToReturn = newItems.slice(0, INITIAL_FETCH_COUNT);
  // A first run seeds the page: what it does not return is old. Later, over maxItems waits for the next run.
  const deferred = cache.isFirstRun ? [] : newItems.slice(INITIAL_FETCH_COUNT).map((item) => item.link);
  await cache.commit({ observed: pageLinks, handed: itemsToReturn.map((item) => item.link), deferred });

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

interface ChannelFeedCheckpoint {
  feeds: Record<string, string>;
  updatedAt: string;
}

const ytChannelCheckpoints = makeCheckpointStore<ChannelFeedCheckpoint>('youtube_channels');

/**
 * How long a resolved handle is trusted. A handle can be reassigned to another channel, and
 * a cache with no end date would follow the old one forever without ever saying so.
 */
const CHANNEL_FEED_TTL_MS = 30 * 86_400_000;

function readChannelFeeds(raw: unknown, nowMs: number): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const saved = raw as ChannelFeedCheckpoint;

  const updatedAt = Date.parse(saved.updatedAt ?? '');
  if (!Number.isFinite(updatedAt) || nowMs - updatedAt > CHANNEL_FEED_TTL_MS) return {};

  const feeds = saved.feeds;
  if (!feeds || typeof feeds !== 'object') return {};

  const out: Record<string, string> = {};
  for (const [entry, feedUrl] of Object.entries(feeds)) {
    if (typeof feedUrl === 'string' && feedUrl) out[entry] = feedUrl;
  }
  return out;
}

async function saveChannelFeeds(
  stepId: string,
  cached: Record<string, string>,
  learned: Record<string, string>,
): Promise<void> {
  const changed = Object.entries(learned).some(([entry, feedUrl]) => cached[entry] !== feedUrl);
  if (!changed) return;
  await ytChannelCheckpoints.save(stepId, {
    feeds: { ...cached, ...learned },
    updatedAt: new Date().toISOString(),
  });
}

interface ChannelFetch {
  entry: string;
  feedUrl?: string;
  latest?: RssFeedItem[];
  logs: string[];
}

function isYoutubeShort(link: string): boolean {
  return /\/shorts\//i.test(link);
}

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** `"Title" (id, published 2026-09-19 10:31, 3 h ago)` — publish time in local time, like the log's own stamps. */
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

/** The feed URL an entry already spells out — no network needed. */
function feedUrlFromEntry(raw: string): string | null {
  if (/feeds\/videos\.xml/i.test(raw)) return raw;

  const channelIdInUrl = raw.match(/channel\/(UC[\w-]+)/);
  if (channelIdInUrl) return `${YT_RSS_BASE}${channelIdInUrl[1]}`;

  if (/^UC[\w-]{20,}$/.test(raw)) return `${YT_RSS_BASE}${raw}`;

  return null;
}

/**
 * The id of the channel a page belongs to. Pattern order matters: a @handle page also carries
 * the ids of channels it links to.
 */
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

/**
 * Resolves a @handle by reading its channel page. The page is large, so the answer is cached;
 * the id is fixed for the life of the handle.
 */
async function resolveFeedFromChannelPage(
  entry: string,
  onLog: (message: string) => void,
): Promise<string | null> {
  const pageUrl = /^https?:\/\//i.test(entry)
    ? entry
    : `https://www.youtube.com/${entry.startsWith('@') ? entry : `@${entry}`}`;

  let html: string;
  try {
    html = await fetchRawText(pageUrl);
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
): Promise<string> {
  const MAX_NEW_PER_RUN = YOUTUBE_SUBS_MAX_PER_RUN;

  const channels = (config.channels ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (channels.length === 0) {
    sendLog('📺 [Flow] YT Subs: no channels configured');
    return '[]';
  }

  const perChannel = Math.max(1, parseInt(config.perChannel ?? '3', 10) || 3);
  const skipShorts = config.skipShorts !== 'false';
  sendLog(`📺 [Flow] YouTube Subscriptions step — ${channels.length} channel(s), latest ${perChannel} each${skipShorts ? ' (Shorts excluded)' : ''}`);

  const nowIso = new Date().toISOString();
  const now = Date.parse(nowIso);
  const windowMs = cacheWindowMs(undefined);
  const windowDays = Math.round(windowMs / DAY_MS);
  const cache = await openSeenCache(ytSubsCheckpoints, stepId);

  const emitted: RssFeedItem[] = [];
  const allKeys: string[] = [];

  const isFresh = (v: RssFeedItem): boolean =>
    !v.pubDate || now - Date.parse(v.pubDate) <= windowMs;

  const cachedFeeds = readChannelFeeds(await ytChannelCheckpoints.load(stepId), now);
  const learnedFeeds: Record<string, string> = {};

  // Fetched concurrently, reported in the order the user listed the channels so the log stays readable.
  const gate = new Semaphore(YT_SUBS_CONCURRENCY);
  const fetched = await Promise.all(channels.map((entry) => gate.runExclusive(
    async (): Promise<ChannelFetch> => {
      const logs: string[] = [];
      const direct = feedUrlFromEntry(entry);
      const feedUrl = direct
        ?? cachedFeeds[entry]
        ?? await resolveFeedFromChannelPage(entry, (message) => logs.push(message));
      if (!feedUrl) return { entry, logs };
      if (!direct) learnedFeeds[entry] = feedUrl;

      try {
        const rawXml = await fetchRawText(feedUrl);
        const videos = parseRssFeed(rawXml).filter((item) => !skipShorts || !isYoutubeShort(item.link));
        return { entry, feedUrl, latest: sortByPubDateDesc(videos).slice(0, perChannel), logs };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logs.push(`📺 [Flow] YT Subs: failed to read feed for ${entry}: ${msg}`);
        return { entry, logs };
      }
    },
  )));

  await saveChannelFeeds(stepId, cachedFeeds, learnedFeeds);

  for (const { entry, feedUrl, latest, logs } of fetched) {
    for (const line of logs) sendLog(line);
    if (!feedUrl || !latest || latest.length === 0) continue;

    allKeys.push(feedUrl, ...latest.map((v) => v.link));

    if (!cache.isKnown(feedUrl)) {
      if (isFresh(latest[0])) {
        sendLog(`📺 [Flow] YT Subs: ${entry} — new channel, seeding latest 1: ${describeVideo(latest[0], now)}`);
        emitted.push(latest[0]);
      } else {
        sendLog(`📺 [Flow] YT Subs: ${entry} — new channel, latest upload ${describeVideo(latest[0], now)} is older than ${windowDays} days — seeding none`);
      }
    } else {
      const unseen = latest.filter((v) => !cache.isKnown(v.link));
      const fresh = unseen.filter(isFresh);
      sendLog(`📺 [Flow] YT Subs: ${entry} — ${fresh.length} new video(s)`);
      for (const v of fresh) sendLog(`📺 [Flow] YT Subs: ${entry} — new: ${describeVideo(v, now)}`);
      // Log never-seen uploads kept out only by their age, so a missing old video can be traced.
      for (const v of unseen.filter((u) => !isFresh(u))) {
        sendLog(`📺 [Flow] YT Subs: ${entry} — skipped ${describeVideo(v, now)}: older than ${windowDays} days`);
      }
      emitted.push(...fresh);
    }
  }

  const byLink = new Map<string, RssFeedItem>();
  for (const v of sortByPubDateDesc(emitted)) {
    if (!byLink.has(v.link)) byLink.set(v.link, v);
  }
  let out = [...byLink.values()];
  // Over the cap: left new, so the next run hands them on.
  let deferred: RssFeedItem[] = [];
  if (out.length > MAX_NEW_PER_RUN) {
    sendLog(`📺 [Flow] YT Subs: capping to the latest ${MAX_NEW_PER_RUN} new video(s)`);
    deferred = out.slice(MAX_NEW_PER_RUN);
    for (const v of deferred) sendLog(`📺 [Flow] YT Subs: held for the next run by the cap: ${describeVideo(v, now)}`);
    out = out.slice(0, MAX_NEW_PER_RUN);
  }
  if (allKeys.length > 0) {
    await cache.commit({ observed: allKeys, handed: out.map((v) => v.link), deferred: deferred.map((v) => v.link) });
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
