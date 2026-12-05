import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { isVocusHost, parseVocusUrl } from '../../../shared/linkSites/vocusLinks';
import { str } from './jsonPick';
import type { PostLink, SiteReadOptions } from './postReader';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import { vocusArticle, vocusCommentPage, vocusPostOf } from './vocusPosts';
import type { XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

const API = 'https://api.vocus.cc/api/comments/v2/article';
const PAGE_SIZE = 10;
const MAX_COMMENTS = 40;
const MAX_COMMENT_PAGES = 5;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function readComments(id: string, writerId: string, postLink: string, signal: AbortSignal | undefined): Promise<XPost[]> {
  const read: XPost[] = [];
  const seen = new Set<string>();
  try {
    for (let page = 1; page <= MAX_COMMENT_PAGES && read.length < MAX_COMMENTS; page++) {
      const url = `${API}/${id}?num=${PAGE_SIZE}&page=${page}&sort=likeCount`;
      const { status, text } = await fetchRawResponse(url, {
        headers: { 'User-Agent': userAgentForUrl(url), Accept: 'application/json' },
        validateRedirectHost: stayOnHosts('vocus', (to) => to.toLowerCase() === 'api.vocus.cc'),
        signal,
      });
      const answer = status === 200 ? vocusCommentPage(parseJson(text), postLink, writerId) : null;
      if (!answer) {
        sendLog(`📝 [vocus] Comments not shown (HTTP ${status})`);
        break;
      }
      read.push(...answer.comments.filter((comment) => !seen.has(comment.id) && seen.add(comment.id)));
      if (answer.onPage < PAGE_SIZE) break;
    }
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`📝 [vocus] Comments unreadable: ${err instanceof Error ? err.message : String(err)}`);
  }
  return read.slice(0, MAX_COMMENTS);
}

export async function readVocusThread({ url }: Pick<PostLink, 'url'>, { comments, signal }: Pick<SiteReadOptions, 'comments' | 'signal'>): Promise<XRead<XThread>> {
  const link = parseVocusUrl(url);
  if (!link) return { status: 400, value: null };
  const { status, text } = await fetchRawResponse(link.url, {
    headers: { ...NAVIGATION_HEADERS, 'User-Agent': userAgentForUrl(link.url) },
    validateRedirectHost: stayOnHosts('vocus', isVocusHost),
    signal,
  });
  if (status !== 200) {
    sendLog(`📝 [vocus] ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  const article = vocusArticle(text);
  const focal = article ? vocusPostOf(article, link) : null;
  if (!article || !focal) {
    sendLog(`📝 [vocus] ${link.id}: the page holds no article the reader knows (the site may have changed its layout)`);
    return { status: 200, value: null };
  }
  const replies = comments && focal.replyCount > 0 ? await readComments(focal.id, str(article.userId), focal.link, signal) : [];
  sendLog(`📝 [vocus] Read ${focal.id} — ${focal.text.length} characters, ${focal.media.length} photo(s), ${replies.length} of ${focal.replyCount} comment(s)${article.isPay === true ? ', paid: the part a visitor is shown' : ''}`);
  return { status: 200, value: { focal, replies } };
}
