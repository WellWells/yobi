import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { FlowUserError } from '../userError';
import { isGamerHomeHost, parseGamerHomeUrl } from '../../../shared/linkSites/gamerHomeLinks';
import { gamerHomeComments, gamerHomeNotice, gamerHomePost } from './gamerHomePosts';
import type { PostLink, SiteReadOptions } from './postReader';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import type { XThread } from './xPosts';
import type { XRead } from './xReader';

const MAX_COMMENTS = 40;

export function gamerHomeRestrictedError(url: string): FlowUserError {
  return new FlowUserError(
    'flow.error.gamerhomeVerifiedOnly',
    { url },
    `巴哈姆特 shows this creation only to signed-in members past its phone check; Yobi does not sign in to it: ${url}`,
  );
}

export async function readGamerHomeThread({ url }: Pick<PostLink, 'url'>, { comments, signal }: Pick<SiteReadOptions, 'comments' | 'signal'>): Promise<XRead<XThread>> {
  const link = parseGamerHomeUrl(url);
  if (!link) return { status: 400, value: null };
  const { status, text } = await fetchRawResponse(link.url, {
    headers: { ...NAVIGATION_HEADERS, 'User-Agent': userAgentForUrl(link.url) },
    validateRedirectHost: stayOnHosts('巴哈姆特小屋', isGamerHomeHost),
    signal,
  });
  if (status !== 200) {
    sendLog(`🎮 [巴哈姆特小屋] ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  const notice = gamerHomeNotice(text);
  if (notice === 'missing') return { status: 404, value: null };
  if (notice === 'restricted') throw gamerHomeRestrictedError(link.url);
  const focal = gamerHomePost(text, link);
  if (!focal) {
    sendLog(`🎮 [巴哈姆特小屋] ${link.id}: the page holds no creation the reader knows (the site may have changed its layout)`);
    return { status: 200, value: null };
  }
  const replies = comments ? gamerHomeComments(text, link.url, focal.author).slice(0, MAX_COMMENTS) : [];
  sendLog(`🎮 [巴哈姆特小屋] Read ${focal.id} — ${focal.text.length} characters, ${focal.media.length} picture(s), ${replies.length} comment(s) and replies`);
  return { status: 200, value: { focal, replies } };
}
