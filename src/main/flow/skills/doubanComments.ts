import { compactPreview } from '../../../shared/textBudget';
import { arr, num, obj, str, type Json } from './jsonPick';
import { doubanTime } from './doubanPosts';
import type { XPost } from './xPosts';

const COMMENT_MAX_CHARS = 300;

export interface DoubanComment {
  post: XPost | null;
  votes: number;
  replies: XPost[];
}

export interface DoubanCommentPage {
  comments: DoubanComment[];
  next: number | null;
}

interface Place {
  link: string;
  op: string;
}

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

export function doubanCommentPage(body: unknown, place: Place): DoubanCommentPage {
  const answer = obj(body);
  const listed = arr(answer?.comments);
  const comments = [...arr(answer?.popular_comments), ...listed].flatMap((raw): DoubanComment[] => {
    const entry = obj(raw);
    const post = comment(entry, place);
    const replies = arr(entry?.replies).map((reply) => comment(obj(reply), place)).filter((reply): reply is XPost => reply !== null);
    return post || replies.length > 0 ? [{ post, votes: num(entry?.vote_count), replies }] : [];
  });
  const step = Math.max(num(answer?.count), listed.length);
  const next = num(answer?.start) + step;
  return { comments, next: step > 0 && next < num(answer?.total) ? next : null };
}

export function doubanReplies(comments: readonly DoubanComment[], max: number): XPost[] {
  const seen = new Set<string>();
  return [...comments]
    .sort((a, b) => b.votes - a.votes)
    .flatMap(({ post, replies }) => (post ? [post, ...replies] : replies))
    .filter((post) => !seen.has(post.id) && seen.add(post.id))
    .slice(0, max);
}
