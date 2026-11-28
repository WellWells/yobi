import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { isTruthSocialHost, parseTruthSocialUrl } from '../../../shared/linkSites/truthSocialLinks';
import { FlowUserError } from '../userError';
import { obj } from './jsonPick';
import { stayOnHosts } from './siteFetch';
import { isTruthSocialPost, truthSocialPost } from './truthSocialPosts';
import type { XThread } from './xPosts';
import type { XRead } from './xReader';

/*
 * Reads a Truth Social post signed out, through the API the site's own pages call. It answers a
 * visitor's post request, but only through a browser's network stack: Cloudflare turns away Node's
 * own `fetch` (403) and lets Chromium's through, so this is Electron's `net`. Replies are shown to
 * an account only (the API answers a visitor 401), so a visitor's read has none.
 */

const API = 'https://truthsocial.com/api/v1/statuses/';
const stayOnTruthSocial = stayOnHosts('Truth Social', isTruthSocialHost);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * The post, with no replies; `value` null when there is none (404 for one the site says does not
 * exist or was removed). `signal` (a flow's Stop) aborts the request in flight.
 */
export async function readTruthSocialThread(url: string, { signal }: { signal?: AbortSignal }): Promise<XRead<XThread>> {
  const link = parseTruthSocialUrl(url);
  if (!link) return { status: 400, value: null };
  const apiUrl = `${API}${link.id}`;
  const { status, text } = await fetchRawResponse(apiUrl, {
    headers: { 'User-Agent': userAgentForUrl(apiUrl), Accept: 'application/json, text/plain, */*' },
    validateRedirectHost: stayOnTruthSocial,
    signal,
  });
  if (status !== 200) {
    sendLog(`🇺🇸 [Truth Social] Post ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  const body = obj(parseJson(text));
  if (!body || !isTruthSocialPost(body)) {
    throw new FlowUserError('flow.error.xPageUnreadable', { url: link.url }, 'Truth Social answered something other than a post (the site may have changed its API)');
  }
  const focal = truthSocialPost(body);
  sendLog(`🇺🇸 [Truth Social] Read — ${focal.media.length + focal.quoteMedia.length} media`);
  return { status: 200, value: { focal, replies: [] } };
}
