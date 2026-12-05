import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { isWalkerLandHost, parseWalkerLandUrl } from '../../../shared/linkSites/walkerlandLinks';
import { isWalkerLandMissingPage, walkerlandPost } from './walkerlandPosts';
import type { PostLink, SiteReadOptions } from './postReader';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import type { XThread } from './xPosts';
import type { XRead } from './xReader';

export async function readWalkerLandThread({ url }: Pick<PostLink, 'url'>, { signal }: Pick<SiteReadOptions, 'signal'>): Promise<XRead<XThread>> {
  const link = parseWalkerLandUrl(url);
  if (!link) return { status: 400, value: null };
  const { status, text } = await fetchRawResponse(link.url, {
    headers: { ...NAVIGATION_HEADERS, 'User-Agent': userAgentForUrl(link.url) },
    validateRedirectHost: stayOnHosts('WalkerLand', isWalkerLandHost),
    signal,
  });
  if (status !== 200) {
    sendLog(`🍜 [WalkerLand] ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  if (isWalkerLandMissingPage(text)) return { status: 404, value: null };
  const focal = walkerlandPost(text, link);
  if (!focal) {
    sendLog(`🍜 [WalkerLand] ${link.id}: the page holds no article the reader knows (the site may have changed its layout)`);
    return { status: 200, value: null };
  }
  sendLog(`🍜 [WalkerLand] Read ${focal.id} — ${focal.text.length} characters, ${focal.media.length} photo(s)`);
  return { status: 200, value: { focal, replies: [] } };
}
