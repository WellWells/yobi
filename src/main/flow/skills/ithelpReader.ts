import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { isIthelpHost, parseIthelpUrl } from '../../../shared/linkSites/ithelpLinks';
import { ithelpPost, ithelpReplies } from './ithelpPosts';
import type { PostLink, SiteReadOptions } from './postReader';
import { NAVIGATION_HEADERS, resolveShortLink, stayOnHosts } from './siteFetch';
import type { XMedia, XThread } from './xPosts';
import type { XRead } from './xReader';

const MAX_REPLIES = 40;

async function atPictureHost(media: XMedia[], signal: AbortSignal | undefined): Promise<XMedia[]> {
  const first = media[0]?.image;
  if (!first) return media;
  let target: URL;
  try {
    target = new URL((await resolveShortLink(first, signal)) ?? '');
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`💻 [iT 邦幫忙] Pictures left at the page's addresses: ${err instanceof Error ? err.message : String(err)}`);
    return media;
  }
  if (target.protocol !== 'https:' || target.pathname !== new URL(first).pathname) return media;
  return media.map((item) => {
    const url = new URL(item.image);
    url.host = target.host;
    const image = url.toString();
    return { ...item, image, copies: [{ url: image, width: item.width, height: item.height }] };
  });
}

export async function readIthelpThread({ url }: Pick<PostLink, 'url'>, { comments, signal }: Pick<SiteReadOptions, 'comments' | 'signal'>): Promise<XRead<XThread>> {
  const link = parseIthelpUrl(url);
  if (!link) return { status: 400, value: null };
  const { status, text } = await fetchRawResponse(link.url, {
    headers: { ...NAVIGATION_HEADERS, 'User-Agent': userAgentForUrl(link.url) },
    validateRedirectHost: stayOnHosts('iT 邦幫忙', isIthelpHost),
    signal,
  });
  if (status !== 200) {
    sendLog(`💻 [iT 邦幫忙] ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  const read = ithelpPost(text, link);
  if (!read) {
    sendLog(`💻 [iT 邦幫忙] ${link.id}: the page holds no post the reader knows (the site may have changed its layout)`);
    return { status: 200, value: null };
  }
  const media = await atPictureHost(read.media, signal);
  const focal = { ...read, media, image: media[0]?.image ?? '' };
  const replies = comments ? ithelpReplies(text, focal).slice(0, MAX_REPLIES) : [];
  sendLog(`💻 [iT 邦幫忙] Read ${focal.id} — ${focal.text.length} characters, ${media.length} picture(s), ${replies.length} of ${focal.replyCount} repl(ies)`);
  return { status: 200, value: { focal, replies } };
}
