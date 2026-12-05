import type { PhotoCopy } from '../../../shared/xMedia';
import { nineGagPostUrl } from '../../../shared/linkSites/nineGagLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';

export function isNineGagMediaHost(host: string): boolean {
  return /(?:^|\.)(?:9cache|9gag)\.com$/i.test(host);
}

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

function embeddedVideoLink(post: Json): string | null {
  const video = obj(post.video);
  const id = str(video?.id);
  if (!id) return null;
  return str(video?.source).toLowerCase() === 'youtube' && /^[\w-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : '';
}

function pollText(polling: Json | undefined): string {
  const metrics = obj(polling?.metrics);
  const ownOptions = arr(metrics?.options);
  const counts = arr(metrics?.counts);
  const options = ownOptions.length > 0 ? ownOptions : arr(polling?.options);
  return options.flatMap((raw, index) => {
    const label = str(obj(raw)?.display).trim();
    if (!label) return [];
    const votes = counts[index];
    return [typeof votes === 'number' ? `- ${label}: ${votes}` : `- ${label}`];
  }).join('\n');
}

export function nineGagPostOf(body: unknown, id: string): Json | null {
  const post = obj(obj(obj(body)?.data)?.post);
  return post && str(post.id) === id ? post : null;
}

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
  comments: XPost[];
  total: number;
}

export function nineGagComments(body: unknown, postId: string, parent?: XPost): NineGagCommentPage | null {
  const answer = obj(body);
  const payload = obj(answer?.payload);
  if (str(answer?.status) !== 'OK' || !payload || !Array.isArray(payload.comments)) return null;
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

export function busiestThreads(comments: readonly XPost[], among: number, count: number): XPost[] {
  return comments.slice(0, among)
    .filter((c) => c.replyCount > 0)
    .sort((a, b) => b.replyCount - a.replyCount)
    .slice(0, count);
}

export function bestReplies(replies: readonly XPost[], count: number): XPost[] {
  const kept = new Set([...replies].sort((a, b) => b.likeCount - a.likeCount).slice(0, count));
  return replies.filter((reply) => kept.has(reply));
}
