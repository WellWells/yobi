import { isFacebookHost, parseFacebookUrl } from '../../../shared/facebookLinks';
import { arr, num, obj, str, type Json } from './jsonPick';

export const REACTION_KINDS: Readonly<Record<string, string>> = {
  '1635855486666999': 'like',
  '1678524932434102': 'love',
  '613557422527858': 'care',
  '115940658764963': 'haha',
  '478547315650144': 'wow',
  '908563459236466': 'sad',
  '444813342392137': 'angry',
};

export interface FacebookCounts {
  reactions: number;
  reactionKinds: Record<string, number>;
  comments: number;
  shares: number;
}

export function countOf(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const text = str(value).replace(/,/g, '');
  const match = /^(\d+(?:\.\d+)?)([KkMm])?$/.exec(text);
  if (!match) return 0;
  const scale = match[2] ? (match[2].toLowerCase() === 'k' ? 1_000 : 1_000_000) : 1;
  return Math.round(Number(match[1]) * scale);
}

function countField(value: unknown): number {
  return typeof value === 'number' ? value : num(obj(value)?.count);
}

export function feedbackCounts(objects: Iterable<Json>): FacebookCounts {
  const counts: FacebookCounts = { reactions: 0, reactionKinds: {}, comments: 0, shares: 0 };
  for (const o of objects) {
    counts.reactions = Math.max(counts.reactions, countField(o.reaction_count), countField(o.unified_reactors));
    counts.shares = Math.max(counts.shares, countField(o.share_count), countOf(o.share_count_reduced));
    counts.comments = Math.max(
      counts.comments,
      num(o.total_comment_count),
      num(obj(obj(o.comment_rendering_instance)?.comments)?.total_count),
      num(obj(obj(o.comment_rendering_instance_for_feed_location)?.comments)?.total_count),
    );
    for (const edge of arr(obj(o.top_reactions)?.edges)) {
      const e = obj(edge);
      const id = str(obj(e?.node)?.id);
      const n = num(e?.reaction_count);
      if (!id || n <= 0) continue;
      const kind = REACTION_KINDS[id] ?? id;
      counts.reactionKinds[kind] = Math.max(counts.reactionKinds[kind] ?? 0, n);
    }
  }
  return counts;
}

export interface FacebookFeedPost extends FacebookCounts {
  id: string;
  author: string;
  createdAt: number;
  text: string;
  link: string;
  postedIn: string;
  sharedText: string;
  mediaCount: number;
}

const OTHER_POST_KEYS = new Set(['attached_story', 'work_reposted_story']);
const MAX_DEPTH = 40;

function findFirst<T>(node: unknown, pick: (key: string, value: unknown) => T | undefined, skip: ReadonlySet<string>, depth = 0): T | undefined {
  if (!node || typeof node !== 'object' || depth > MAX_DEPTH) return undefined;
  const entries = Array.isArray(node) ? node.map((v, i) => [String(i), v] as const) : Object.entries(node as Json);
  for (const [key, value] of entries) {
    const found = pick(key, value);
    if (found !== undefined) return found;
  }
  for (const [key, value] of entries) {
    if (skip.has(key)) continue;
    const found = findFirst(value, pick, skip, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

function eachObject(node: unknown, visit: (json: Json) => void, skip: ReadonlySet<string>, depth = 0): void {
  if (!node || typeof node !== 'object' || depth > MAX_DEPTH) return;
  if (Array.isArray(node)) {
    for (const item of node) eachObject(item, visit, skip, depth + 1);
    return;
  }
  const json = node as Json;
  visit(json);
  for (const [key, value] of Object.entries(json)) if (!skip.has(key)) eachObject(value, visit, skip, depth + 1);
}

function isStory(json: Json): boolean {
  return json.__typename === 'Story' && typeof json.post_id === 'string' && json.post_id.length > 0;
}

function messageText(node: unknown, skip: ReadonlySet<string>): string {
  return findFirst(node, (key, value) => {
    if (key !== 'message') return undefined;
    const text = str(obj(value)?.text);
    return text || undefined;
  }, skip) ?? '';
}

function postLink(story: Json): string {
  const candidates = [
    str(story.permalink_url),
    findFirst(story, (key, value) => (key === 'permalink_url' || key === 'wwwURL') && str(value) ? str(value) : undefined, OTHER_POST_KEYS) ?? '',
    str(story.url),
  ];
  for (const url of candidates) {
    try {
      if (url && isFacebookHost(new URL(url).hostname)) return url;
    } catch {
    }
  }
  return '';
}

function readStory(story: Json): FacebookFeedPost {
  const feedbackId = str(obj(story.feedback)?.id);
  const copies: Json[] = [];
  if (feedbackId) eachObject(story, (json) => { if (json.id === feedbackId) copies.push(json); }, OTHER_POST_KEYS);
  const actor = findFirst(story, (key, value) => {
    if (key !== 'actors') return undefined;
    const first = obj(arr(value)[0]);
    return str(first?.name) ? first : undefined;
  }, OTHER_POST_KEYS);
  const media = new Set<string>();
  eachObject(story.attachments, (json) => {
    if ((json.__typename === 'Photo' || json.__typename === 'Video') && str(json.id)) media.add(str(json.id));
  }, new Set(['creation_story', ...OTHER_POST_KEYS]));
  const to = obj(story.to);
  const shared = obj(story.attached_story);
  return {
    id: str(story.post_id),
    author: str(actor?.name),
    createdAt: (num(story.creation_time) || num(findFirst(story, (key, value) => key === 'creation_time' && num(value) > 0 ? value : undefined, OTHER_POST_KEYS))) * 1_000,
    text: messageText(story, OTHER_POST_KEYS),
    link: postLink(story),
    postedIn: to && to.id !== actor?.id ? str(to.name) : '',
    sharedText: shared ? messageText(shared, new Set()) : '',
    mediaCount: media.size,
    ...feedbackCounts(copies),
  };
}

function fullness(post: FacebookFeedPost): number {
  return [post.author, post.createdAt > 0, post.text, post.link, post.reactions > 0].filter(Boolean).length;
}

export function readFeedPosts(answers: readonly unknown[]): FacebookFeedPost[] {
  const out = new Map<string, FacebookFeedPost>();
  const visit = (node: unknown, depth: number): void => {
    if (!node || typeof node !== 'object' || depth > MAX_DEPTH) return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    const json = node as Json;
    if (json.sponsored_data) return;
    if (isStory(json)) {
      const id = str(json.post_id);
      const read = readStory(json);
      const seen = out.get(id);
      if (!seen || fullness(read) > fullness(seen)) out.set(id, read);
      return;
    }
    for (const value of Object.values(json)) visit(value, depth + 1);
  };
  for (const answer of answers) visit(answer, 0);
  return [...out.values()];
}

export function newestFirst(posts: readonly FacebookFeedPost[]): FacebookFeedPost[] {
  return [...posts].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function feedPostCount(answers: readonly unknown[]): number {
  return readFeedPosts(answers).length;
}

const ORIGIN = 'https://www.facebook.com';

const NOT_A_FEED = new Set([
  'watch', 'reel', 'reels', 'search', 'login', 'login.php', 'marketplace', 'events', 'stories', 'photo', 'photo.php',
  'share', 'hashtag', 'notifications', 'messages', 'settings', 'friends', 'gaming', 'saved', 'help', 'policies',
  'privacy', 'permalink.php', 'story.php', 'video.php', 'home.php', 'bookmarks', 'live', 'ads', 'business',
]);

export function facebookFeedUrl(raw: string): string | null {
  const input = raw.trim();
  if (!input) return null;
  if (/^[A-Za-z0-9.]{3,80}$/.test(input) && !NOT_A_FEED.has(input.toLowerCase())) return `${ORIGIN}/${input}/`;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !isFacebookHost(url.hostname) || url.username || url.password || url.port) return null;
  if (parseFacebookUrl(url.href)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] === 'profile.php') {
    const id = url.searchParams.get('id') ?? '';
    return /^\d{1,25}$/.test(id) ? `${ORIGIN}/profile.php?id=${id}` : null;
  }
  if (parts[0] === 'groups') {
    const group = parts[1] ?? '';
    return /^[A-Za-z0-9._-]{1,100}$/.test(group) && group !== 'feed' && group !== 'discover' ? `${ORIGIN}/groups/${group}/` : null;
  }
  if (parts[0] === 'people' && /^\d{1,25}$/.test(parts[2] ?? '')) return `${ORIGIN}/profile.php?id=${parts[2]}`;
  const name = parts[0] ?? '';
  if (!/^[A-Za-z0-9.]{1,80}$/.test(name) || NOT_A_FEED.has(name.toLowerCase())) return null;
  return `${ORIGIN}/${name}/`;
}

const RECENT_POSTS_FILTER = btoa(JSON.stringify({ 'recent_posts:0': JSON.stringify({ name: 'recent_posts', args: '' }) }));

export function facebookSearchUrl(query: string, recent: boolean): string {
  const params = new URLSearchParams({ q: query });
  if (recent) params.set('filters', RECENT_POSTS_FILTER);
  return `${ORIGIN}/search/posts/?${params.toString()}`;
}
