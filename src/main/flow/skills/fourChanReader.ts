import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { parseFourChanUrl } from '../../../shared/linkSites/fourChanLinks';
import { FlowUserError } from '../userError';
import { fourChanThread, threadPosts } from './fourChanPosts';
import type { PostLink, SiteReadOptions } from './postReader';
import { stayOnHosts } from './siteFetch';
import type { XThread } from './xPosts';
import type { XRead } from './xReader';

const API_HOST = 'a.4cdn.org';
const stayOnApi = stayOnHosts('4chan', (host) => host.toLowerCase() === API_HOST);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export async function readFourChanThread(
  { url }: Pick<PostLink, 'url'>,
  { comments, signal }: Pick<SiteReadOptions, 'comments' | 'signal'>,
): Promise<XRead<XThread>> {
  const link = parseFourChanUrl(url);
  if (!link) return { status: 400, value: null };
  const apiUrl = `https://${API_HOST}/${link.board}/thread/${link.thread}.json`;
  const { status, text } = await fetchRawResponse(apiUrl, {
    headers: { 'User-Agent': userAgentForUrl(apiUrl), Accept: 'application/json' },
    validateRedirectHost: stayOnApi,
    signal,
  });
  if (status !== 200) {
    sendLog(`🍀 [4chan] Thread ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  const posts = threadPosts(parseJson(text), link.thread);
  if (!posts) {
    throw new FlowUserError('flow.error.xPageUnreadable', { url: link.url }, '4chan answered something other than the thread (the site may have changed its API)');
  }
  const thread = fourChanThread(posts, link, comments);
  sendLog(`🍀 [4chan] Read ${link.id} — ${thread.focal.media.length} media, ${thread.replies.length} of ${posts.length - 1} repl(ies)`);
  return { status: 200, value: thread };
}
