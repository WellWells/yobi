import { sendLog } from '../../helpers';
import { SitePageTimeout, withSitePage } from '../../sitePage';
import type { RecordedResponse } from '../../sitePageRecorder';
import { isTumblrHost } from '../../../shared/linkSites/tumblrLinks';
import type { PostLink } from './postReader';
import { arr, num, obj, str, type Json } from './jsonPick';
import { tumblrBlocksText } from './tumblrText';
import type { XPost } from './xPosts';

/*
 * A post's replies, as the post's own page receives them in a hidden window: the page asks the
 * site's API for the first fifty (best first, some with their replies) with a token of its own,
 * which Yobi never replays. Nothing is clicked or scrolled: a click lands on the sign-in wall.
 */

/** How long the page may take to ask for the replies: 2 to 5 s measured. */
const REPLIES_TIMEOUT_MS = 20_000;
const POLL_MS = 250;
const MAX_REPLIES = 40;

/** Whether an answer is this post's first page of replies. */
function isFirstPage(url: string, link: PostLink): boolean {
  try {
    const { hostname, pathname, searchParams } = new URL(url);
    return isTumblrHost(hostname) && !searchParams.has('cursor')
      && pathname.toLowerCase() === `/api/v2/blog/${link.author.toLowerCase()}/post/${link.id}/replies`;
  } catch {
    return false;
  }
}

/** A reply, or null for one that was removed (its text is the site's own sentence) or has no words. */
function reply(node: Json, post: PostLink, parent: string): XPost | null {
  if (node.objectType !== 'post_note' || node.type !== 'reply' || node.isGravestone === true) return null;
  const author = str(obj(node.blog)?.name);
  const text = tumblrBlocksText(arr(node.content).map((raw) => obj(raw) ?? {}));
  if (!author || !text) return null;
  const likes = num(obj(obj(node.engagements)?.like)?.count);
  return {
    id: str(node.replyId) || str(node.id),
    author,
    // What the analysis reads beside who: how liked, and whom it answers.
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

/** The replies of one answer, in the site's order, each followed by the replies under it; null when it is none. */
export function tumblrReplies(answer: unknown, post: PostLink): XPost[] | null {
  const timeline = obj(obj(obj(answer)?.response)?.timeline);
  if (!timeline || !Array.isArray(timeline.elements)) return null;
  const out: XPost[] = [];
  for (const raw of timeline.elements) {
    const node = obj(raw);
    if (!node) continue;
    const top = reply(node, post, '');
    if (top) out.push(top);
    // A removed reply's answers stay: people were still talking to each other.
    for (const rawChild of arr(obj(node.children)?.elements)) {
      const child = obj(rawChild);
      const under = child ? reply(child, post, top?.author ?? '') : null;
      if (under) out.push(under);
    }
  }
  return out.slice(0, MAX_REPLIES);
}

/** The recorded answer's replies; null while there is none. */
function answered(recorded: readonly RecordedResponse[], link: PostLink): XPost[] | null {
  const answer = recorded.find((entry) => isFirstPage(entry.url, link));
  if (!answer) return null;
  if (answer.status !== 200) throw new Error(`the replies answered HTTP ${answer.status}`);
  let replies: XPost[] | null = null;
  try {
    replies = tumblrReplies(JSON.parse(answer.body), link);
  } catch {
    // Not JSON: reported just below.
  }
  if (!replies) throw new Error('the replies answered something other than a list');
  return replies;
}

/**
 * The replies a visitor is shown, at most `MAX_REPLIES`; none (with a log line) when the page gives
 * none in time. `signal` (a flow's Stop) ends it and is thrown.
 */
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
