import { instagramMediaId, instagramProfileLink, instagramStoriesLink, type InstagramRef } from '../../../shared/instagramLinks';
import { xAnalyzeInput } from '../../../shared/builtinFlows';
import { sendLog } from '../../helpers';
import { decodeHtmlEntities } from '../../htmlEntities';
import { TIMELINE_KEY, type CapturedPage } from '../../instagram/signedInPage';
import { FlowUserError } from '../userError';
import { readInstagramPost, readProfileId, readStoryPage, sentToProfile } from './instagramPosts';
import { arr, findJson, obj, str, type Json } from './jsonPick';
import { formatPostTime } from './xReader';
import type { XMedia, XPost, XThread } from './xPosts';

export const PROFILE_POSTS = 12;
export const MENU_POSTS = 9;
export const PROFILE_MEDIA_MAX = 40;
const COMMENTED_POSTS = 3;

export interface ProfileIo {
  profile(author: string): Promise<CapturedPage>;
  stories(author: string): Promise<CapturedPage>;
  comments(mediaId: string, postLink: string): Promise<XPost[]>;
  pause(): Promise<void>;
}

function metaContent(html: string, name: string): string {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    if (!new RegExp(`\\b(?:name|property)=["']${name.replace(/[.:]/g, '\\$&')}["']`, 'i').test(tag)) continue;
    const content = /\bcontent=(["'])([\s\S]*?)\1/i.exec(tag)?.[2] ?? '';
    return decodeHtmlEntities(content).trim();
  }
  return '';
}

export interface ProfilePage {
  id: string;
  name: string;
  summary: string;
  bio: string;
  picture: string;
}

export function findProfileUser(answers: readonly unknown[], author: string): Json | undefined {
  const name = author.toLowerCase();
  return findJson(answers, (node) => str(node.username).toLowerCase() === name && typeof node.biography === 'string');
}

export function readProfilePage(page: Pick<CapturedPage, 'html' | 'answers'>, author: string): ProfilePage {
  const { html } = page;
  const title = metaContent(html, 'og:title');
  const name = new RegExp(`^(.*?)\\s*\\(@${author.replace(/\./g, '\\.')}\\)`, 'i').exec(title)?.[1]?.trim() ?? '';
  const user = findProfileUser(page.answers, author);
  const userId = [user?.id, user?.pk].map((v) => (typeof v === 'number' ? String(v) : str(v))).find((v) => /^\d{1,25}$/.test(v));
  const picture = metaContent(html, 'og:image');
  return {
    id: userId ?? readProfileId(html),
    name: name || str(user?.full_name).trim(),
    summary: metaContent(html, 'description') || metaContent(html, 'og:description'),
    bio: str(user?.biography).trim(),
    picture: /^https:\/\//i.test(picture) ? picture : '',
  };
}

export function readTimelinePosts(answers: readonly unknown[]): XPost[] {
  const out: XPost[] = [];
  const seen = new Set<string>();
  for (const answer of answers) {
    const connection = obj(obj(obj(answer)?.data)?.[TIMELINE_KEY]);
    for (const edge of arr(connection?.edges)) {
      const post = readInstagramPost(obj(edge)?.node);
      if (!post || seen.has(post.id)) continue;
      seen.add(post.id);
      out.push(post);
    }
  }
  return out;
}

export function storiesUp(user: Json | undefined): boolean | undefined {
  return typeof user?.latest_reel_media === 'number' ? user.latest_reel_media > 0 : undefined;
}

async function storyCount(io: ProfileIo, author: string): Promise<number> {
  await io.pause();
  try {
    const page = await io.stories(author);
    const { answered, reel } = readStoryPage(page.answers, { author });
    if (!answered && !sentToProfile(page.landed)) sendLog(`📷 [Instagram] Stories unreadable on the profile: the stories page held no reels (HTTP ${page.status}) — it asked ${page.operations.join(', ') || 'nothing'}`);
    return reel?.items.length ?? 0;
  } catch (err) {
    sendLog(`📷 [Instagram] Stories unreadable on the profile: ${err instanceof Error ? err.message : String(err)}`);
    return 0;
  }
}

export function allPosts(posts: readonly XPost[]): XPost[] {
  const out: XPost[] = [];
  let files = 0;
  for (const post of posts) {
    if (post.media.length === 0) continue;
    if (files + post.media.length > PROFILE_MEDIA_MAX) break;
    files += post.media.length;
    out.push(post);
  }
  return out;
}

export function mostEngaged(posts: readonly XPost[], count = COMMENTED_POSTS): XPost[] {
  return posts
    .filter((p) => p.replyCount > 0)
    .sort((a, b) => b.likeCount + b.replyCount - (a.likeCount + a.replyCount))
    .slice(0, count);
}

function mediaSummary(media: readonly XMedia[]): string {
  const photos = media.filter((m) => m.kind === 'photo').length;
  const videos = media.length - photos;
  const parts = [photos ? `${photos} photo${photos > 1 ? 's' : ''}` : '', videos ? `${videos} video${videos > 1 ? 's' : ''}` : ''];
  return parts.filter(Boolean).join(', ') || 'no media';
}

export function accountDigest(profile: ProfilePage, author: string, link: string, posts: readonly XPost[], comments: ReadonlyMap<XPost, XPost[]>): string {
  const head = [
    `ACCOUNT: @${author}${profile.name ? ` (${profile.name})` : ''}`,
    profile.summary ? `PROFILE SUMMARY: ${profile.summary}` : '',
    `BIO: ${profile.bio || '(none)'}`,
    `LINK: ${link}`,
  ].filter(Boolean).join('\n');
  const postBlocks = posts.map((p, index) => [
    `[${index + 1}] ${formatPostTime(p.createdAt)} · ${mediaSummary(p.media)} · ${p.likeCount} likes · ${p.replyCount} comments`,
    p.text || '(no caption)',
    p.link,
  ].join('\n'));
  const commentBlocks = [...comments.entries()].map(([post, list]) => [
    `[${posts.indexOf(post) + 1}] ${list.length} of ${post.replyCount} comments read`,
    ...list.map((c) => `${c.author ? `@${c.author}` : c.name}: ${c.text}`),
  ].join('\n'));
  return [
    head,
    `LATEST POSTS (${posts.length}, newest first):\n\n${postBlocks.join('\n\n')}`,
    commentBlocks.length > 0 ? `COMMENTS ON THE MOST ENGAGED POSTS:\n\n${commentBlocks.join('\n\n')}` : 'COMMENTS: none could be read.',
  ].join('\n\n---\n\n');
}

export async function readInstagramProfile(ref: InstagramRef, io: ProfileIo, comments: boolean): Promise<XThread> {
  const author = ref.author;
  const page = await io.profile(author);
  const profile = page.status < 400 ? readProfilePage(page, author) : null;
  if (!profile?.id) {
    throw new FlowUserError('flow.error.instagramNoAccount', { account: `@${author}` }, `Instagram account not found: @${author} (HTTP ${page.status})`);
  }
  if (!findProfileUser(page.answers, author)) {
    sendLog(`📷 [Instagram] Profile @${author}: the account's own record (username + biography) is not among the page's data — bio left empty`);
  }
  const posts = readTimelinePosts(page.answers).slice(0, PROFILE_POSTS);
  if (posts.length === 0) {
    sendLog(`📷 [Instagram] Profile @${author}: no posts among the page's answers — it asked ${page.operations.join(', ') || 'nothing'}`);
    throw new FlowUserError('flow.error.instagramNoPosts', { account: `@${author}` }, `No readable posts on @${author}: none yet, a private account, or the page changed`);
  }
  const name = profile.name || posts[0].name;
  const link = instagramProfileLink(author);
  const taken = allPosts(posts);
  const focal: XPost = {
    id: author,
    author,
    name,
    createdAt: posts[0].createdAt,
    text: profile.bio,
    link,
    image: profile.picture || posts[0].image,
    replyCount: 0,
    likeCount: 0,
    inReplyTo: '',
    isRepost: false,
    media: taken.flatMap((p) => p.media),
    quoteMedia: [],
  };

  if (comments) {
    const read = new Map<XPost, XPost[]>();
    for (const post of mostEngaged(posts)) {
      await io.pause();
      const list = await io.comments(instagramMediaId(post.id), post.link).catch((err: unknown) => {
        sendLog(`📷 [Instagram] Comments of ${post.link} unreadable: ${err instanceof Error ? err.message : String(err)}`);
        return [] as XPost[];
      });
      if (list.length > 0) read.set(post, list);
    }
    sendLog(`📷 [Instagram] Profile @${author}: ${posts.length} post(s), comments under ${read.size}`);
    return { focal, replies: [], account: { text: accountDigest({ ...profile, name }, author, link, posts, read), posts: posts.length } };
  }
  if (ref.pick === 'all') return { focal, replies: [] };

  const stories = storiesUp(findProfileUser(page.answers, author)) === false ? 0 : await storyCount(io, author);
  sendLog(`📷 [Instagram] Profile @${author}: ${posts.length} post(s), ${stories} stor${stories === 1 ? 'y' : 'ies'} up`);
  const items = posts.slice(0, MENU_POSTS).flatMap((post, index) =>
    post.media[0] ? [{ link: post.link, number: index + 1, media: post.media[0], linked: false }] : []);
  return {
    focal: {
      ...focal,
      picks: {
        items,
        all: instagramProfileLink(author, 'all'),
        account: {
          cover: profile.picture || posts[0].image,
          allCount: taken.length,
          ...(stories > 0 ? { stories: { count: stories, link: instagramStoriesLink(author) } } : {}),
          analyze: xAnalyzeInput(link),
        },
      },
    },
    replies: [],
  };
}
