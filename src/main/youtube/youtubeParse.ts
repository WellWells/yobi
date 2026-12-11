import type { Json } from '../flow/skills/jsonPick';
import { arr, obj, str } from '../flow/skills/jsonPick';
import { youtubeWatchUrl } from '../../shared/youtubeUrl';
import { continuationOf, textOf, valuesOf } from './innertube';
import { ageSecondsOf, countOf } from './youtubeText';

export interface YoutubeVideo {
  id: string;
  url: string;
  title: string;
  channel: string;
  channelId: string;
  length: string;
  published: string;
  ageSeconds: number | null;
  views: number | null;
  live: boolean;
}

export interface YoutubeChannel {
  id: string;
  name: string;
  handle: string;
  subscribers: string;
  url: string;
}

export interface YoutubeComment {
  id: string;
  author: string;
  text: string;
  published: string;
  likes: string;
  replyCount: string;
  byChannel: boolean;
}

export interface YoutubeCommentThread extends YoutubeComment {
  repliesToken: string;
}

export interface YoutubeCommentPage {
  threads: YoutubeCommentThread[];
  total: string;
  newestToken: string;
  nextToken: string;
}

export interface YoutubeVideoDetails {
  id: string;
  url: string;
  title: string;
  channels: { name: string; url: string }[];
  views: number | null;
  likes: string;
  published: string;
  description: string;
  commentsToken: string;
}

const CHANNEL_ID = /^UC[\w-]{22}$/;

export function youtubeChannelUrl(id: string): string {
  return `https://www.youtube.com/channel/${id}`;
}

function browseIdOf(node: unknown): string {
  const id = str(valuesOf(node, 'browseEndpoint')[0]?.browseId);
  return CHANNEL_ID.test(id) ? id : '';
}

function videoOf(node: Json, hl: string): YoutubeVideo | null {
  const id = str(node.videoId);
  const title = textOf(node.title);
  if (!/^[\w-]{11}$/.test(id) || !title) return null;
  const live = arr(node.badges).some((badge) => str(obj(obj(badge)?.metadataBadgeRenderer)?.style) === 'BADGE_STYLE_TYPE_LIVE_NOW');
  const owner = node.ownerText ?? node.longBylineText;
  const published = textOf(node.publishedTimeText);
  return {
    id,
    url: youtubeWatchUrl(id),
    title,
    channel: textOf(owner),
    channelId: browseIdOf(owner),
    length: textOf(node.lengthText),
    published,
    ageSeconds: live ? 0 : ageSecondsOf(published, hl),
    views: countOf(textOf(node.viewCountText)),
    live,
  };
}

export interface YoutubeSearchPage {
  videos: YoutubeVideo[];
  nextToken: string;
  hasList: boolean;
}

export function readSearchPage(answer: Json, hl: string): YoutubeSearchPage {
  const sections = valuesOf(answer, 'itemSectionRenderer');
  const seen = new Set<string>();
  const videos: YoutubeVideo[] = [];
  for (const row of sections.flatMap((section) => arr(section.contents))) {
    const node = obj(obj(row)?.videoRenderer);
    const video = node ? videoOf(node, hl) : null;
    if (!video || seen.has(video.id)) continue;
    seen.add(video.id);
    videos.push(video);
  }
  return { videos, nextToken: valuesOf(answer, 'continuationItemRenderer').map(continuationOf).find(Boolean) ?? '', hasList: sections.length > 0 };
}

export function readChannelResults(answer: Json): YoutubeChannel[] {
  return valuesOf(answer, 'channelRenderer').flatMap((node) => {
    const id = str(node.channelId);
    const name = textOf(node.title);
    if (!CHANNEL_ID.test(id) || !name) return [];
    const labels = [textOf(node.subscriberCountText), textOf(node.videoCountText)];
    const handle = labels.find((label) => label.startsWith('@')) ?? '';
    return [{ id, name, handle, subscribers: handle ? labels.find((label) => label !== handle) ?? '' : labels[0], url: youtubeChannelUrl(id) }];
  });
}

export function readResolvedChannel(answer: Json): string {
  const id = str(obj(obj(answer.endpoint)?.browseEndpoint)?.browseId);
  return CHANNEL_ID.test(id) ? id : '';
}

function ownersOf(secondary: Json | undefined): { name: string; url: string }[] {
  const owner = obj(obj(secondary?.owner)?.videoOwnerRenderer);
  if (!owner) return [];
  const named = (name: string, id: string): { name: string; url: string }[] => (name ? [{ name, url: id ? youtubeChannelUrl(id) : '' }] : []);
  const single = named(textOf(owner.title), browseIdOf(owner.title) || browseIdOf(owner.navigationEndpoint));
  if (single.length > 0) return single;
  return valuesOf(owner, 'listItemViewModel').flatMap((item) => named(textOf(item.title), browseIdOf(item)));
}

export function readVideoDetails(answer: Json, id: string): YoutubeVideoDetails | null {
  const primary = valuesOf(answer, 'videoPrimaryInfoRenderer')[0];
  if (!primary) return null;
  const secondary = valuesOf(answer, 'videoSecondaryInfoRenderer')[0];
  const likeButton = valuesOf(valuesOf(primary, 'likeButtonViewModel')[0], 'buttonViewModel')[0];
  const likes = str(likeButton?.title).trim();
  const comments = valuesOf(answer, 'itemSectionRenderer').find((section) => section.sectionIdentifier === 'comment-item-section');
  return {
    id,
    url: youtubeWatchUrl(id),
    title: textOf(primary.title),
    channels: ownersOf(secondary),
    views: countOf(textOf(obj(obj(primary.viewCount)?.videoViewCountRenderer)?.viewCount)),
    likes: /\d/.test(likes) ? likes : '',
    published: textOf(primary.dateText),
    description: textOf(secondary?.attributedDescription),
    commentsToken: continuationOf(comments),
  };
}

function commentOf(payload: Json): YoutubeComment | null {
  const properties = obj(payload.properties);
  const author = obj(payload.author);
  const toolbar = obj(payload.toolbar);
  const id = str(properties?.commentId);
  const text = textOf(properties?.content);
  if (!id || !text) return null;
  return {
    id,
    author: str(author?.displayName),
    text,
    published: str(properties?.publishedTime),
    likes: str(toolbar?.likeCountNotliked).trim(),
    replyCount: str(toolbar?.replyCount).trim(),
    byChannel: author?.isCreator === true,
  };
}

export function readReplies(answer: Json): YoutubeComment[] {
  return valuesOf(answer, 'commentEntityPayload').flatMap((payload) => commentOf(payload) ?? []);
}

export function readCommentPage(answer: Json): YoutubeCommentPage {
  const items = arr(answer.onResponseReceivedEndpoints).flatMap((endpoint) => {
    const parts = obj(endpoint);
    return arr((obj(parts?.reloadContinuationItemsCommand) ?? obj(parts?.appendContinuationItemsAction))?.continuationItems);
  }).flatMap((item): Json[] => [obj(item) ?? {}]);
  const byId = new Map(readReplies(answer).map((comment) => [comment.id, comment]));
  const threads = items.flatMap((item): YoutubeCommentThread[] => {
    const thread = obj(item.commentThreadRenderer);
    const id = str(valuesOf(thread, 'commentViewModel').find((model) => str(model.commentId))?.commentId);
    const comment = byId.get(id);
    return comment ? [{ ...comment, repliesToken: continuationOf(thread?.replies) }] : [];
  });
  const header = items.map((item) => obj(item.commentsHeaderRenderer)).find(Boolean);
  const orders = arr(valuesOf(header, 'sortFilterSubMenuRenderer')[0]?.subMenuItems);
  return {
    threads,
    total: textOf(header?.countText),
    newestToken: continuationOf(obj(orders[1])?.serviceEndpoint),
    nextToken: items.map((item) => continuationOf(item.continuationItemRenderer)).find(Boolean) ?? '',
  };
}
