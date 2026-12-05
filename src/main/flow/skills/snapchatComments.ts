import { arr, num, obj, str, type Json } from './jsonPick';
import type { XPost } from './xPosts';

const API = 'https://www.snapchat.com/api/spotlight-comments';

export interface SnapchatCommentId {
  high: string;
  low: string;
}

export interface SnapchatComment {
  post: XPost;
  key: SnapchatCommentId;
  who: string;
  replies: number;
}

export interface SnapchatCommentPage {
  comments: SnapchatComment[];
  cursor: string;
}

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

function commentPost(parts: CommentParts, postLink: string, parent?: SnapchatComment): XPost {
  const { id, who, text, createdAt, likes, replies } = parts;
  const said = [who || '(no name)', likes > 0 ? `${likes} likes` : '', parent ? `reply to ${parent.who || 'a comment'}` : ''];
  return {
    id, author: '', name: said.filter(Boolean).join(' · '), createdAt, text, link: postLink, image: '', replyCount: replies, likeCount: likes,
    inReplyTo: parent?.post.id ?? '', isRepost: false, media: [], quoteMedia: [],
  };
}

function count(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function apiComment(raw: unknown, postLink: string, parent?: SnapchatComment): SnapchatComment[] {
  const comment = obj(raw);
  const key = { high: str(obj(comment?.replyId)?.highBits), low: str(obj(comment?.replyId)?.lowBits) };
  const text = str(comment?.replyText).trim();
  if (!comment || !key.high || !key.low || !text) return [];
  const likes = arr(comment.reactCounts).map(obj).find((react) => str(react?.reactTypeId) === '1');
  const who = str(comment.replyPosterDisplayName).trim() || str(comment.replyPosterMutableUsername).trim();
  const replies = count(comment.threadedReplyCount);
  const post = commentPost({
    id: `${key.high}-${key.low}`, who, text, createdAt: count(comment.replyTimestampMs), likes: count(likes?.reactCount), replies,
  }, postLink, parent);
  return [{ post, key, who, replies }];
}

export function snapchatCommentPage(body: unknown, postLink: string, parent?: SnapchatComment): SnapchatCommentPage | null {
  const answer = obj(body);
  if (!Array.isArray(answer?.comments)) return null;
  return {
    comments: answer.comments.flatMap((raw) => apiComment(raw, postLink, parent)),
    cursor: str(answer.nextCursor),
  };
}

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
