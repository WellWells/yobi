import { sendLog } from '../../helpers';
import { fetchRawResponse, type RawFetchResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { isOkRuHost, parseOkRuUrl, type OkRuLink } from '../../../shared/linkSites/okRuLinks';
import { FlowUserError } from '../userError';
import { okRuComments, okRuTopic, withOkRuShared, type OkRuShared } from './okRuPosts';
import { okRuVideoPost, readOkRuVideo, type OkRuVideo } from './okRuVideo';
import type { PostLink, SiteReadOptions } from './postReader';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import type { XMedia, XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

/*
 * Reads an OK.ru topic, note or video signed out, by plain requests for its page. A topic's page
 * has the post whole and its twenty newest comments; a video's shows a visitor no comments. A
 * reshare's has the shared post cut short, so that one is read from its own page.
 *
 * Now and then the site sends a visitor through VK's automatic
 * sign-in instead of answering. That redirect is never followed: the same page is asked for again,
 * and answers.
 */

const stayOnOkRu = stayOnHosts('OK.ru', isOkRuHost);

/** The pauses before a page that redirected off the site is asked for again. */
const ASK_AGAIN_MS = [1_000, 2_000] as const;

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchPage(url: string, signal: AbortSignal | undefined): Promise<RawFetchResponse> {
  for (let attempt = 0; ; attempt++) {
    let left = '';
    try {
      return await fetchRawResponse(url, {
        headers: { 'User-Agent': userAgentForUrl(url), ...NAVIGATION_HEADERS },
        validateRedirectHost: (host) => {
          if (!isOkRuHost(host)) left = host;
          stayOnOkRu(host);
        },
        signal,
      });
    } catch (err) {
      signal?.throwIfAborted();
      const wait = ASK_AGAIN_MS[attempt];
      if (!left || wait === undefined) throw err;
      sendLog(`🟠 [OK.ru] Sent to ${left} — asking again`);
      await pause(wait, signal);
    }
  }
}

function unreadable(link: OkRuLink): FlowUserError {
  return new FlowUserError('flow.error.xPageUnreadable', { url: link.url }, 'OK.ru answered a page without the post (the site may have changed it, or shows it to its members only)');
}

/** The small page that plays a video. */
async function readEmbed(videoId: string, signal: AbortSignal | undefined): Promise<{ status: number; html: string; video: OkRuVideo | 'missing' | null }> {
  const url = `https://ok.ru/videoembed/${videoId}`;
  const { status, text } = await fetchPage(url, signal);
  return { status, html: text, video: status === 200 ? readOkRuVideo(text, videoId, userAgentForUrl(url)) : null };
}

/** The videos a topic shows, one request each; one that cannot be read is left out, the post stays. */
async function readVideos(videoIds: readonly string[], signal: AbortSignal | undefined): Promise<XMedia[]> {
  const media: XMedia[] = [];
  for (const videoId of videoIds) {
    try {
      const { status, html, video } = await readEmbed(videoId, signal);
      if (video && video !== 'missing' && video.media) media.push(video.media);
      else sendLog(`🟠 [OK.ru] Video ${videoId} of the post has no file to read (HTTP ${status}, ${video === 'missing' ? 'shown as unavailable' : video ? 'no playable version' : 'no player'}, ${html.length} B)`);
    } catch (err) {
      signal?.throwIfAborted();
      sendLog(`🟠 [OK.ru] Video ${videoId} of the post could not be read: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return media;
}

function readReplies(html: string, post: XPost): XPost[] {
  try {
    return okRuComments(html, post);
  } catch (err) {
    sendLog(`🟠 [OK.ru] Comments unreadable: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

/** The post on a topic's page with its videos, and the post it shares, unread; null when the page holds none. */
async function topicPost(html: string, link: OkRuLink, signal: AbortSignal | undefined): Promise<{ post: XPost; shared: OkRuShared | null } | null> {
  const topic = okRuTopic(html, link);
  if (!topic) return null;
  const { post, videoIds, shared } = topic;
  const videos = await readVideos(videoIds, signal);
  return { post: { ...post, media: [...post.media, ...videos], image: post.image || videos[0]?.image || '' }, shared };
}

/** The post a reshare shares, from its own page; null when it cannot be read, and the reshare stays. */
async function readShared(link: OkRuLink | null, signal: AbortSignal | undefined): Promise<XPost | null> {
  if (!link) return null;
  try {
    if (link.id.startsWith('video-')) return (await readVideo(link, signal)).value?.focal ?? null;
    const { status, text } = await fetchPage(link.url, signal);
    return status === 200 ? (await topicPost(text, link, signal))?.post ?? null : null;
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🟠 [OK.ru] The shared ${link.id} could not be read: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

async function readTopic(link: OkRuLink, { comments, signal }: SiteReadOptions): Promise<XRead<XThread>> {
  const { status, text } = await fetchPage(link.url, signal);
  if (status !== 200) {
    sendLog(`🟠 [OK.ru] ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  const topic = await topicPost(text, link, signal);
  if (!topic) throw unreadable(link);
  const { post, shared } = topic;
  const focal = shared ? withOkRuShared(post, shared, await readShared(shared.link, signal)) : post;
  const replies = comments ? readReplies(text, focal) : [];
  sendLog(`🟠 [OK.ru] Read ${link.id} — ${focal.media.length + focal.quoteMedia.length} media, ${replies.length} of ${focal.replyCount} comment(s)`);
  return { status: 200, value: { focal, replies } };
}

/** The video's page, which also has its description; its embed when the site shows something else. */
async function readVideo(link: OkRuLink, signal: AbortSignal | undefined): Promise<XRead<XThread>> {
  const videoId = link.id.replace(/^\D+/, '');
  let page: RawFetchResponse | null = null;
  try {
    page = await fetchPage(link.url, signal);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🟠 [OK.ru] Video page unreadable, reading its embed: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (page && page.status !== 200) {
    sendLog(`🟠 [OK.ru] ${link.id} not shown (HTTP ${page.status})`);
    return { status: page.status, value: null };
  }
  let html = page?.text ?? '';
  let video = page ? readOkRuVideo(html, videoId, userAgentForUrl(link.url)) : null;
  const whole = video !== null;
  if (!video) {
    const embed = await readEmbed(videoId, signal);
    if (embed.status !== 200) return { status: embed.status, value: null };
    ({ html, video } = embed);
  }
  if (video === 'missing') return { status: 404, value: null };
  if (!video) throw unreadable(link);
  const focal = okRuVideoPost(html, videoId, video, whole);
  sendLog(`🟠 [OK.ru] Read ${link.id} — ${focal.media.length} media${whole ? '' : ' (from its embed)'}`);
  return { status: 200, value: { focal, replies: [] } };
}

/**
 * The post and, when asked, the comments its page shows; `value` null when the site shows none
 * (404 for one it says does not exist). `signal` (a flow's Stop) aborts the request in flight.
 */
export async function readOkRuThread(postLink: PostLink, options: SiteReadOptions): Promise<XRead<XThread>> {
  const link = parseOkRuUrl(postLink.url);
  if (!link) return { status: 400, value: null };
  return link.id.startsWith('video-') ? readVideo(link, options.signal) : readTopic(link, options);
}
