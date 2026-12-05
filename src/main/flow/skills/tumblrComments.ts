import { sendLog } from '../../helpers';
import { SitePageTimeout, withSitePage } from '../../sitePage';
import type { RecordedResponse } from '../../sitePageRecorder';
import { isTumblrHost } from '../../../shared/linkSites/tumblrLinks';
import type { PostLink } from './postReader';
import { arr, num, obj, str, type Json } from './jsonPick';
import { tumblrBlocksText } from './tumblrText';
import type { XPost } from './xPosts';

const REPLIES_TIMEOUT_MS = 20_000;
const POLL_MS = 250;
const MAX_REPLIES = 40;

function isFirstPage(url: string, link: PostLink): boolean {
  try {
    const { hostname, pathname, searchParams } = new URL(url);
    return isTumblrHost(hostname) && !searchParams.has('cursor')
      && pathname.toLowerCase() === `/api/v2/blog/${link.author.toLowerCase()}/post/${link.id}/replies`;
  } catch {
    return false;
  }
}

function reply(node: Json, post: PostLink, parent: string): XPost | null {
  if (node.objectType !== 'post_note' || node.type !== 'reply' || node.isGravestone === true) return null;
  const author = str(obj(node.blog)?.name);
  const text = tumblrBlocksText(arr(node.content).map((raw) => obj(raw) ?? {}));
  if (!author || !text) return null;
  const likes = num(obj(obj(node.engagements)?.like)?.count);
  return {
    id: str(node.replyId) || str(node.id),
    author,
    name: [likes > 0 ? `${likes} likes` : '', parent ? `reply to @${parent}` : ''].filter(Boolean).join(' · '),
    createdAt: num(node.timestamp) * 1_000,
    text,
    link: post.url,
    image: '',
    replyCount: num(node.replyCount),
    likeCount: likes,
    inReplyTo: str(node.parentReplyId),
    isRepost: false,
    media: [],
    quoteMedia: [],
  };
}

export function tumblrReplies(answer: unknown, post: PostLink): XPost[] | null {
  const timeline = obj(obj(obj(answer)?.response)?.timeline);
  if (!timeline || !Array.isArray(timeline.elements)) return null;
  const out: XPost[] = [];
  for (const raw of timeline.elements) {
    const node = obj(raw);
    if (!node) continue;
    const top = reply(node, post, '');
    if (top) out.push(top);
    for (const rawChild of arr(obj(node.children)?.elements)) {
      const child = obj(rawChild);
      const under = child ? reply(child, post, top?.author ?? '') : null;
      if (under) out.push(under);
    }
  }
  return out.slice(0, MAX_REPLIES);
}

function answered(recorded: readonly RecordedResponse[], link: PostLink): XPost[] | null {
  const answer = recorded.find((entry) => isFirstPage(entry.url, link));
  if (!answer) return null;
  if (answer.status !== 200) throw new Error(`the replies answered HTTP ${answer.status}`);
  let replies: XPost[] | null = null;
  try {
    replies = tumblrReplies(JSON.parse(answer.body), link);
  } catch {
  }
  if (!replies) throw new Error('the replies answered something other than a list');
  return replies;
}

export async function readTumblrReplies(link: PostLink, signal: AbortSignal | undefined): Promise<XPost[]> {
  try {
    return await withSitePage('tumblr', link.url, signal, async (_page, recorded) => {
      const started = Date.now();
      while (Date.now() - started < REPLIES_TIMEOUT_MS) {
        signal?.throwIfAborted();
        const replies = answered(recorded, link);
        if (replies) return replies;
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      }
      throw new SitePageTimeout('tumblr', REPLIES_TIMEOUT_MS);
    });
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`⚠️ [Tumblr] Post ${link.id}: no replies read (${err instanceof Error ? err.message : String(err)})`);
    return [];
  }
}
