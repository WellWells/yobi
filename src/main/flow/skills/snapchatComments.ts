import { arr, num, obj, str, type Json } from './jsonPick';
import type { XPost } from './xPosts';

/*
 * Comments under a Spotlight, from the request the page's own script makes for more of them and for
 * the replies to one (`/api/spotlight-comments`, no sign-in, some 25 a page, 10 for replies), or the
 * first page of them in the page's JSON-LD. A commenter has a display name only: Snapchat gives a
 * visitor no account names here.
 */

const API = 'https://www.snapchat.com/api/spotlight-comments';

/** A comment's 64-bit id pair, as the API takes it to ask for its replies. */
export interface SnapchatCommentId {
  high: string;
  low: string;
}

export interface SnapchatComment {
  post: XPost;
  key: SnapchatCommentId;
  /** Who wrote it, without what the analysis is told besides. */
  who: string;
  replies: number;
}

export interface SnapchatCommentPage {
  comments: SnapchatComment[];
  /** Asks for the next page; "" on the last. */
  cursor: string;
}

/** The address of a page of comments, or (`parent`) of the replies to one. */
export function snapchatCommentsUrl(id: string, { cursor, parent }: { cursor?: string; parent?: SnapchatCommentId } = {}): string {
  const query = new URLSearchParams({ snapId: id });
  if (parent) {
    query.set('parentHigh', parent.high);
    query.set('parentLow', parent.low);
  }
  if (cursor) query.set('cursor', cursor);
  return `${API}?${query.toString()}`;
}

interface CommentParts {
  id: string;
  who: string;
  text: string;
  createdAt: number;
  likes: number;
  replies: number;
}

/**
 * The analysis reads who and what, so the name also carries the likes and whom a reply answers —
 * after a stand-in for a commenter with no name, or the likes would read as one.
 */
function commentPost(parts: CommentParts, postLink: string, parent?: SnapchatComment): XPost {
  const { id, who, text, createdAt, likes, replies } = parts;
  const said = [who || '(no name)', likes > 0 ? `${likes} likes` : '', parent ? `reply to ${parent.who || 'a comment'}` : ''];
  return {
    id, author: '', name: said.filter(Boolean).join(' · '), createdAt, text, link: postLink, image: '', replyCount: replies, likeCount: likes,
    inReplyTo: parent?.post.id ?? '', isRepost: false, media: [], quoteMedia: [],
  };
}

/** The API writes its 64-bit numbers and counts as strings. */
function count(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function apiComment(raw: unknown, postLink: string, parent?: SnapchatComment): SnapchatComment[] {
  const comment = obj(raw);
  const key = { high: str(obj(comment?.replyId)?.highBits), low: str(obj(comment?.replyId)?.lowBits) };
  const text = str(comment?.replyText).trim();
  // A comment that is only a sticker has no words to read.
  if (!comment || !key.high || !key.low || !text) return [];
  const likes = arr(comment.reactCounts).map(obj).find((react) => str(react?.reactTypeId) === '1');
  const who = str(comment.replyPosterDisplayName).trim() || str(comment.replyPosterMutableUsername).trim();
  const replies = count(comment.threadedReplyCount);
  const post = commentPost({
    id: `${key.high}-${key.low}`, who, text, createdAt: count(comment.replyTimestampMs), likes: count(likes?.reactCount), replies,
  }, postLink, parent);
  return [{ post, key, who, replies }];
}

/** An API answer's comments; null when it is not one. `parent`: the comment whose replies it answers. */
export function snapchatCommentPage(body: unknown, postLink: string, parent?: SnapchatComment): SnapchatCommentPage | null {
  const answer = obj(body);
  if (!Array.isArray(answer?.comments)) return null;
  return {
    comments: answer.comments.flatMap((raw) => apiComment(raw, postLink, parent)),
    cursor: str(answer.nextCursor),
  };
}

/** The comments the page's own JSON-LD lists (about the first 25), for when the API does not answer. */
export function snapchatPageComments(posting: Json | undefined, postLink: string): XPost[] {
  return arr(posting?.comment).flatMap((raw) => {
    const comment = obj(raw);
    const text = str(comment?.text).trim();
    if (!comment || !text) return [];
    const at = Date.parse(str(comment.datePublished));
    return [commentPost({
      id: str(obj(comment.identifier)?.value),
      who: str(obj(comment.author)?.name).trim(),
      text,
      createdAt: Number.isFinite(at) ? at : 0,
      likes: num(obj(comment.interactionStatistic)?.userInteractionCount),
      replies: num(comment.commentCount),
    }, postLink)];
  });
}
