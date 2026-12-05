import {
  instagramHighlightLink, instagramMediaId, instagramPostLink, instagramStoriesLink, instagramStoryLink, parseInstagramUrl, type InstagramRef,
} from '../../../shared/instagramLinks';
import { arr, findJson, num, obj, str, type Json } from './jsonPick';
import { idOf, mediaItem, ownMedia, queryData, readPrefetchedQueries } from './metaMedia';
import { audienceFromFlag, type PostAudience } from './postAudience';
import type { PostPicks, XMedia, XPost, XThread } from './xPosts';

const PAGE_QUERY = 'adp_PolarisLoggedOutDesktopWWWPostRootContentQuery';

function emptyPost(): Omit<XPost, 'id' | 'author' | 'name' | 'createdAt' | 'text' | 'link'> {
  return { image: '', replyCount: 0, likeCount: 0, inReplyTo: '', isRepost: false, media: [], quoteMedia: [] };
}

function linkOf(media: Json, author: string): string {
  if (str(media.product_type) === 'story') return instagramStoryLink(author, idOf(media.pk));
  return instagramPostLink(str(media.code), str(media.product_type) === 'clips');
}

function instagramAudience(media: Json, user: Json | undefined): PostAudience {
  const audience = str(media.audience);
  if (audience && audience !== 'default') return 'restricted';
  return audienceFromFlag(typeof user?.is_private === 'boolean' ? !user.is_private : undefined);
}

export function readInstagramPost(value: unknown): XPost | null {
  const media = obj(value);
  const user = obj(media?.user);
  const author = str(user?.username);
  if (!media || !author || !(str(media.code) || idOf(media.pk))) return null;
  const items = ownMedia(media);
  return {
    ...emptyPost(),
    id: str(media.code) || idOf(media.pk),
    author,
    name: str(user?.full_name),
    createdAt: num(media.taken_at) * 1_000,
    text: str(obj(media.caption)?.text),
    link: linkOf(media, author),
    image: items[0]?.image ?? '',
    replyCount: num(media.comment_count),
    likeCount: num(media.like_count),
    media: items,
    audience: instagramAudience(media, user),
  };
}

function readComment(value: unknown, postLink: string): XPost | null {
  const comment = obj(value);
  const user = obj(comment?.user);
  const id = idOf(comment?.pk) || idOf(comment?.id);
  const text = str(comment?.text);
  if (!comment || !id || !text) return null;
  return {
    ...emptyPost(),
    id,
    author: str(user?.username),
    name: str(user?.full_name),
    createdAt: num(comment.created_at) * 1_000,
    text,
    link: `${postLink}c/${id}/`,
    replyCount: num(comment.child_comment_count),
    likeCount: num(comment.comment_like_count),
  };
}

export function readComments(list: readonly unknown[], postLink: string): XPost[] {
  return list.map((c) => readComment(c, postLink)).filter((c): c is XPost => c !== null);
}

export function readInstagramPage(html: string): XThread | null {
  const data = queryData(readPrefetchedQueries(html, `"${PAGE_QUERY}`), PAGE_QUERY);
  const root = obj(data?.xig_polaris_media);
  const focal = readInstagramPost(root?.if_not_gated_logged_out);
  if (!root || !focal) return null;
  const nodes = arr(obj(root.comments_connection)?.edges).map((edge) => obj(edge)?.node);
  return { focal, replies: readComments(nodes, focal.link) };
}

export function readInfoItem(body: unknown): XPost | null {
  return readInstagramPost(arr(obj(body)?.items)[0]);
}

const FIND_DEPTH = 40;

export function findPostIn(values: readonly unknown[], code: string): XPost | null {
  const mediaId = instagramMediaId(code);
  const stack: Array<[unknown, number]> = values.map((value) => [value, 0]);
  let bare: XPost | null = null;
  while (stack.length > 0) {
    const [value, depth] = stack.pop()!;
    if (Array.isArray(value)) {
      if (depth < FIND_DEPTH) for (const item of value) stack.push([item, depth + 1]);
      continue;
    }
    const node = obj(value);
    if (!node) continue;
    const pk = idOf(node.pk) || idOf(node.id).split('_')[0];
    if (pk === mediaId && str(node.code) && obj(node.user)) {
      const post = readInstagramPost(node);
      if (post && post.media.length > 0) return post;
      bare ??= post;
    }
    if (depth < FIND_DEPTH) for (const child of Object.values(node)) if (child && typeof child === 'object') stack.push([child, depth + 1]);
  }
  return bare;
}

export const MAX_STORY_ITEMS = 20;

export interface StoryReelItem {
  id: string;
  createdAt: number;
  media: XMedia;
}

export interface StoryReel {
  author: string;
  name: string;
  title: string;
  items: StoryReelItem[];
  latestAt: number;
}

export const REELS_MEDIA_KEY = 'xdt_api__v1__feed__reels_media';

function reelOf(value: unknown): StoryReel | null {
  const reel = obj(value);
  const user = obj(reel?.user);
  if (!reel || !user) return null;
  const items = arr(reel.items).map(obj).filter((m): m is Json => m !== undefined);
  return {
    author: str(user.username),
    name: str(user.full_name),
    title: str(reel.title),
    items: items.flatMap((m) => {
      const id = idOf(m.pk);
      const media = id ? mediaItem(m) : null;
      return media ? [{ id, createdAt: num(m.taken_at) * 1_000, media }] : [];
    }),
    latestAt: Math.max(0, ...items.map((m) => num(m.taken_at))) * 1_000,
  };
}

export function storyReelsIn(values: readonly unknown[]): Json[] | null {
  let answered = false;
  const reels: Json[] = [];
  const take = (list: readonly unknown[]): void => {
    answered = true;
    for (const reel of list) {
      const node = obj(reel);
      if (node) reels.push(node);
    }
  };
  findJson(values, (node) => {
    const graphql = obj(node[REELS_MEDIA_KEY]);
    if (graphql) take(arr(graphql.reels_media));
    const map = node.status === 'ok' ? obj(node.reels) : undefined;
    if (map) take(Object.values(map));
    return false;
  });
  return answered ? reels : null;
}

export type StoryReelWant = { key: string } | { author: string };

export interface StoryPageRead {
  answered: boolean;
  reel: StoryReel | null;
}

export function sentToProfile(landed: string | undefined): boolean {
  return landed !== undefined && parseInstagramUrl(landed)?.kind === 'profile';
}

export function readStoryPage(values: readonly unknown[], want: StoryReelWant): StoryPageRead {
  const reels = storyReelsIn(values);
  const matches = (reel: Json): boolean => {
    const id = idOf(reel.id);
    if ('key' in want) return id === want.key;
    return !id.startsWith('highlight:') && str(obj(reel.user)?.username).toLowerCase() === want.author.toLowerCase();
  };
  const found = (reels ?? []).filter(matches).map(reelOf).filter((r): r is StoryReel => r !== null);
  found.sort((a, b) => b.items.length - a.items.length);
  return { answered: reels !== null, reel: found[0] ?? null };
}

function allLink(reel: StoryReel, ref: InstagramRef): string {
  return ref.kind === 'highlight' ? instagramHighlightLink(ref.id, 'all') : instagramStoriesLink(reel.author, 'all');
}

function oneLink(reel: StoryReel, ref: InstagramRef, item: StoryReelItem): string {
  return ref.kind === 'highlight' ? instagramHighlightLink(ref.id, 'one', item.id) : instagramStoryLink(reel.author, item.id, 'one');
}

export function storyReelPost(reel: StoryReel, ref: InstagramRef): XPost | null {
  const newest = reel.items.slice(-MAX_STORY_ITEMS);
  const post: XPost = {
    ...emptyPost(),
    id: ref.id,
    author: reel.author,
    name: reel.name,
    createdAt: reel.latestAt,
    text: reel.title,
    link: ref.url.replace(/\?.*$/, ''),
    image: newest[0]?.media.image ?? '',
    media: newest.map((item) => item.media),
  };
  if (ref.pick === 'one') {
    const item = reel.items.find((i) => i.id === ref.item);
    return item ? { ...post, id: item.id, createdAt: item.createdAt, image: item.media.image, media: [item.media] } : null;
  }
  if (ref.pick === 'all' || reel.items.length === 1) return post;
  const linked = ref.kind === 'story' ? ref.id : '';
  const picks: PostPicks = {
    items: reel.items.map((item, index) => ({
      link: oneLink(reel, ref, item),
      number: index + 1,
      media: item.media,
      linked: item.id === linked,
    })),
    all: allLink(reel, ref),
  };
  return { ...post, picks };
}

export function readProfileId(html: string): string {
  return /"profile_id":"(\d{1,25})"/.exec(html)?.[1] ?? '';
}
