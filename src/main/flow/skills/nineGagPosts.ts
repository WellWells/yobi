import type { PhotoCopy } from '../../../shared/xMedia';
import { nineGagPostUrl } from '../../../shared/linkSites/nineGagLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';

/*
 * Parsing what 9GAG's own pages read: a post (`/v1/post`) and its comments (`comment-list.json`).
 * Both write plain text (a raw "&" in titles and comments), so no entity is decoded.
 */

/** 9GAG's media CDN (`img-9gag-fun.9cache.com`) and its own hosts. */
export function isNineGagMediaHost(host: string): boolean {
  return /(?:^|\.)(?:9cache|9gag)\.com$/i.test(host);
}

/** An https URL on a 9GAG media host; "" for anything else. */
function mediaUrl(value: unknown): string {
  const raw = str(value).trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    return isNineGagMediaHost(url.hostname) ? url.toString() : '';
  } catch {
    return '';
  }
}

/** The jpg versions, smallest first. `image460c` is a cropped cover and is not one of them. */
function photoCopies(images: Json): PhotoCopy[] {
  const copies: PhotoCopy[] = [];
  for (const key of ['image460', 'image700']) {
    const image = obj(images[key]);
    const url = mediaUrl(image?.url);
    const width = num(image?.width);
    const height = num(image?.height);
    if (!url || width <= 0 || height <= 0 || copies.some((c) => c.url === url)) continue;
    copies.push({ url, width, height });
  }
  return copies;
}

/**
 * The post's one picture or video. A video is told by its mp4 (`image460sv`), whose `url` is the
 * H.264 one (H.265, VP9 and AV1 copies have names of their own); without sound it is a GIF.
 */
function postMedia(images: Json): XMedia[] {
  const copies = photoCopies(images);
  const largest = copies.at(-1);
  const clip = obj(images.image460sv);
  const clipUrl = mediaUrl(clip?.url);
  if (clip && clipUrl) {
    const width = num(clip.width);
    const height = num(clip.height);
    return [{
      kind: num(clip.hasAudio) > 0 ? 'video' : 'gif',
      image: largest?.url ?? '',
      width,
      height,
      durationMs: Math.round(num(clip.duration) * 1_000),
      variants: [{ url: clipUrl, bitrate: 0, width, height }],
    }];
  }
  if (!largest) return [];
  return [{ kind: 'photo', image: largest.url, width: largest.width, height: largest.height, durationMs: 0, variants: [], copies }];
}

/**
 * The video page a post of the site's first years embeds (`video`): its YouTube link, "" when the
 * post embeds one from elsewhere, null when it embeds none. 9GAG holds only the video's thumbnail.
 */
function embeddedVideoLink(post: Json): string | null {
  const video = obj(post.video);
  const id = str(video?.id);
  if (!id) return null;
  return str(video?.source).toLowerCase() === 'youtube' && /^[\w-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : '';
}

/** A poll's options with their votes, one per line; "" for a post without one. */
function pollText(polling: Json | undefined): string {
  const metrics = obj(polling?.metrics);
  const ownOptions = arr(metrics?.options);
  const counts = arr(metrics?.counts);
  // The votes are by place in the metrics' own list of options.
  const options = ownOptions.length > 0 ? ownOptions : arr(polling?.options);
  return options.flatMap((raw, index) => {
    const label = str(obj(raw)?.display).trim();
    if (!label) return [];
    const votes = counts[index];
    return [typeof votes === 'number' ? `- ${label}: ${votes}` : `- ${label}`];
  }).join('\n');
}

/** The post inside the API's answer; null when the answer is not the post asked for. */
export function nineGagPostOf(body: unknown, id: string): Json | null {
  const post = obj(obj(obj(body)?.data)?.post);
  return post && str(post.id) === id ? post : null;
}

/**
 * The post: its title, its description, its embedded video's link and its poll as text. An
 * anonymous one names nobody. An embedded video's thumbnail is not the post's picture.
 */
export function nineGagPost(post: Json): XPost {
  const id = str(post.id);
  const creator = post.isAnonymous === true ? undefined : obj(post.creator);
  const author = str(creator?.username);
  const pictured = postMedia(obj(post.images) ?? {});
  const embedded = embeddedVideoLink(post);
  const media = embedded === null ? pictured : [];
  return {
    id,
    author,
    name: str(creator?.fullName) || author,
    createdAt: num(post.creationTs) * 1_000,
    text: [str(post.title).trim(), str(post.description).trim(), embedded ?? '', pollText(obj(post.polling))].filter(Boolean).join('\n\n'),
    link: nineGagPostUrl(id),
    image: pictured[0]?.image ?? '',
    replyCount: num(post.commentsCount),
    likeCount: num(post.upVoteCount),
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia: [],
  };
}

export interface NineGagCommentPage {
  /** The comments with words, in the site's order (pinned, then most popular). */
  comments: XPost[];
  /** How many the post has, replies included, as this API counts them. */
  total: number;
}

/**
 * One answer of `comment-list.json`; null when it is not one. A comment that is only a picture has
 * no words for an analysis and is left out, as is a deleted one. `parent`: the comment these answer.
 *
 * The analysis reads who and what, so a comment's name carries its score and whose thread it is in
 * (a reply may answer another reply: its text then starts with that one's "@name").
 */
export function nineGagComments(body: unknown, postId: string, parent?: XPost): NineGagCommentPage | null {
  const answer = obj(body);
  const payload = obj(answer?.payload);
  if (str(answer?.status) !== 'OK' || !payload || !Array.isArray(payload.comments)) return null;
  // A parent without a name opens with its score, which is nobody's thread.
  const [opening] = parent?.name.split(' · ') ?? [];
  const thread = !parent ? '' : opening.startsWith('@') ? `in ${opening}'s thread` : 'reply';
  const seen = new Set<string>();
  const comments = payload.comments.flatMap((raw): XPost[] => {
    const comment = obj(raw);
    const id = str(comment?.commentId);
    const text = str(comment?.text).trim();
    if (!comment || !id || !text || num(comment.isDeleted) > 0 || seen.has(id)) return [];
    seen.add(id);
    const user = str(obj(comment.user)?.displayName);
    const score = num(comment.likeCount) - num(comment.dislikeCount);
    return [{
      id,
      author: '',
      name: [user ? `@${user}` : '', `score ${score}`, thread].filter(Boolean).join(' · '),
      createdAt: num(comment.timestamp) * 1_000,
      text,
      link: `${nineGagPostUrl(postId)}#cs_comment_id=${id}`,
      image: '',
      replyCount: num(comment.childrenTotal),
      likeCount: num(comment.likeCount),
      inReplyTo: parent?.id ?? '',
      isRepost: false,
      media: [],
      quoteMedia: [],
    }];
  });
  return { comments, total: num(payload.total) };
}

/** The threads worth one more request: the most answered of the first comments. */
export function busiestThreads(comments: readonly XPost[], among: number, count: number): XPost[] {
  return comments.slice(0, among)
    .filter((c) => c.replyCount > 0)
    .sort((a, b) => b.replyCount - a.replyCount)
    .slice(0, count);
}

/** The best-liked replies of a thread, in the order they were written. */
export function bestReplies(replies: readonly XPost[], count: number): XPost[] {
  const kept = new Set([...replies].sort((a, b) => b.likeCount - a.likeCount).slice(0, count));
  return replies.filter((reply) => kept.has(reply));
}
