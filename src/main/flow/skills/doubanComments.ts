import { compactPreview } from '../../../shared/textBudget';
import { arr, num, obj, str, type Json } from './jsonPick';
import { doubanTime } from './doubanPosts';
import type { XPost } from './xPosts';

/*
 * Parsing a page of the comments Douban's phone-site API lists (`<post>/comments`), oldest first.
 * A review's, a note's and a status's replies are nested under the comment they answer, the first
 * few of them; a topic's are in the list itself, naming the one they answer in `ref_comment`.
 */

/** A comment's length in the analysis: up to 100 of them go into one prompt. */
const COMMENT_MAX_CHARS = 300;

export interface DoubanComment {
  /** Null for one no longer shown whose replies still are. */
  post: XPost | null;
  votes: number;
  replies: XPost[];
}

export interface DoubanCommentPage {
  comments: DoubanComment[];
  /** Where the next page starts; null when this was the last. */
  next: number | null;
}

interface Place {
  /** The post's own link: a comment has no page of its own for a visitor. */
  link: string;
  /** The account number of who wrote the post. */
  op: string;
}

/** A comment still shown, with its words; null for one deleted, hidden, folded or without text. */
function comment(raw: Json | undefined, place: Place): XPost | null {
  if (!raw || raw.is_deleted === true || raw.is_disabled === true || raw.is_folded === true) return null;
  const id = String(raw.id ?? '');
  const text = compactPreview(str(raw.text), COMMENT_MAX_CHARS);
  const author = obj(raw.author);
  const name = str(author?.name).trim();
  if (!/^\d+$/.test(id) || !text) return null;
  const votes = num(raw.vote_count);
  const answered = obj(raw.ref_comment);
  const answeredName = str(obj(answered?.author)?.name).trim();
  const op = place.op !== '' && str(author?.id) === place.op;
  return {
    id,
    author: '',
    // The analysis reads who and what: the name carries what the thread adds to it.
    name: [op ? `${name} (OP)` : name, votes > 0 ? `votes ${votes}` : '', answeredName ? `reply to ${answeredName}` : ''].filter(Boolean).join(' · '),
    createdAt: doubanTime(raw.create_time),
    text,
    link: place.link,
    image: '',
    replyCount: num(raw.total_replies),
    likeCount: votes,
    inReplyTo: str(raw.parent_comment_id) || String(answered?.id ?? ''),
    isRepost: false,
    media: [],
    quoteMedia: [],
  };
}

/** One page: a topic's popular comments (its first page alone has them), then the list. */
export function doubanCommentPage(body: unknown, place: Place): DoubanCommentPage {
  const answer = obj(body);
  const listed = arr(answer?.comments);
  const comments = [...arr(answer?.popular_comments), ...listed].flatMap((raw): DoubanComment[] => {
    const entry = obj(raw);
    const post = comment(entry, place);
    const replies = arr(entry?.replies).map((reply) => comment(obj(reply), place)).filter((reply): reply is XPost => reply !== null);
    // Replies outlive a comment that is gone; they keep its place among the votes.
    return post || replies.length > 0 ? [{ post, votes: num(entry?.vote_count), replies }] : [];
  });
  // `total` counts what the list pages through (the post's own count adds the nested replies). A
  // page leaves comments out after it is cut, so it may hold fewer than the `count` it covers.
  const step = Math.max(num(answer?.count), listed.length);
  const next = num(answer?.start) + step;
  return { comments, next: step > 0 && next < num(answer?.total) ? next : null };
}

/**
 * The comments read, as replies: each once, the most-voted first (the list is oldest first, which
 * under a busy post is only the early crowd), equal ones in the site's order, and a comment's
 * nested replies right after it.
 */
export function doubanReplies(comments: readonly DoubanComment[], max: number): XPost[] {
  const seen = new Set<string>();
  return [...comments]
    .sort((a, b) => b.votes - a.votes)
    .flatMap(({ post, replies }) => (post ? [post, ...replies] : replies))
    .filter((post) => !seen.has(post.id) && seen.add(post.id))
    .slice(0, max);
}
