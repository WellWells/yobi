import { isPreviewableFeedUrl } from '../shared/feedPreview';
import type { FeedDiscoveryResult, FeedPreviewResult } from '../shared/feedPreview';
import { feedItemTitle, readFeed, RSS_BURST_CAP } from './flow/skills/rssRead';
import { discoverFeeds } from './urlParser';
import { sendLog } from './helpers';
import { localizeUserFacingError, t } from './i18n';

function looksLikeWebPage(body: string): boolean {
  return /<!doctype html|<html[\s>]/i.test(body.slice(0, 4_096));
}

function rawReadFailure(raw: string, strings: Record<string, string>): string | null {
  const http = /^HTTP (\d{3})$/.exec(raw);
  if (http) return t(strings, 'flow.feedPreview.error.http', { status: http[1] });
  if (/^Raw fetch timed out/.test(raw)) return t(strings, 'flow.feedPreview.error.timeout');
  const tooLarge = /^Raw fetch body exceeded (\d+) MB/.exec(raw);
  if (tooLarge) return t(strings, 'flow.feedPreview.error.tooLarge', { limit: `${tooLarge[1]} MB` });
  if (/ERR_NAME_NOT_RESOLVED/.test(raw)) return t(strings, 'flow.feedPreview.error.notFound');
  return null;
}

export function feedPreviewError(raw: string, strings: Record<string, string>): string {
  return rawReadFailure(raw, strings) ?? t(strings, 'flow.feedPreview.error', { error: localizeUserFacingError(raw, strings) });
}

export async function findSiteFeeds(siteUrl: string, strings: Record<string, string>): Promise<FeedDiscoveryResult> {
  try {
    const feeds = await discoverFeeds(siteUrl);
    return feeds.length > 0 ? { status: 'found', feeds } : { status: 'none' };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    sendLog(`📡 [Flow] Could not look for a feed at ${siteUrl.trim()}: ${raw}`);
    const error = rawReadFailure(raw, strings) ?? localizeUserFacingError(raw, strings);
    return { status: 'error', message: t(strings, 'flow.skill.rss.discover.error', { error }) };
  }
}

export async function previewFeed(
  url: string,
  signal: AbortSignal,
  strings: Record<string, string>,
): Promise<FeedPreviewResult> {
  const address = url.trim();
  if (!isPreviewableFeedUrl(address)) return { status: 'error', message: t(strings, 'flow.skill.rss.url.error') };
  try {
    const { items, body } = await readFeed(address, signal);
    if (items.length === 0) return { status: 'empty', notFeed: looksLikeWebPage(body) };
    return {
      status: 'items',
      items: items.slice(0, RSS_BURST_CAP).map((item) => ({
        title: feedItemTitle(item),
        link: item.link,
        ...(item.pubDate ? { date: item.pubDate } : {}),
      })),
    };
  } catch (err) {
    if (signal.aborted) return { status: 'cancelled' };
    const raw = err instanceof Error ? err.message : String(err);
    sendLog(`📡 [Flow] Feed preview failed for ${address}: ${raw}`);
    return { status: 'error', message: feedPreviewError(raw, strings) };
  }
}
