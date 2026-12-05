import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { isIfoodieHost, parseIfoodieUrl } from '../../../shared/linkSites/ifoodieLinks';
import { ifoodiePost } from './ifoodiePosts';
import type { PostLink, SiteReadOptions } from './postReader';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import type { XRead } from './xReader';
import type { XThread } from './xPosts';

export async function readIfoodieThread({ url }: Pick<PostLink, 'url'>, { signal }: Pick<SiteReadOptions, 'signal'>): Promise<XRead<XThread>> {
  const link = parseIfoodieUrl(url);
  if (!link) return { status: 400, value: null };
  const { status, text } = await fetchRawResponse(link.url, {
    headers: { ...NAVIGATION_HEADERS, 'User-Agent': userAgentForUrl(link.url) },
    validateRedirectHost: stayOnHosts('iFoodie', isIfoodieHost),
    signal,
  });
  if (status !== 200) {
    sendLog(`🍜 [iFoodie] ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  const focal = ifoodiePost(text, link);
  if (!focal) {
    sendLog(`🍜 [iFoodie] ${link.id}: the page holds no post the reader knows (the site may have changed its layout)`);
    return { status: 200, value: null };
  }
  sendLog(`🍜 [iFoodie] Read ${focal.id} — ${focal.text.length} characters, ${focal.media.length} photo(s)`);
  return { status: 200, value: { focal, replies: [] } };
}
