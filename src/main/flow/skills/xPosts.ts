import type { PhotoCopy } from '../../../shared/xMedia';
import type { PostCard } from '../../../shared/postCard';
import type { SegmentPlan } from '../../downloader/streamTypes';
import { decodeHtmlEntities } from '../../htmlEntities';
import { arr, obj, str, type Json } from './jsonPick';
import { audienceFromFlag, combineAudience, type PostAudience } from './postAudience';
import type { XGraphqlResult } from './xSsr';

export interface XPost {
  id: string;
  author: string;
  name: string;
  createdAt: number;
  text: string;
  link: string;
  image: string;
  replyCount: number;
  likeCount: number;
  shareCount?: number;
  reactionKinds?: Readonly<Record<string, number>>;
  inReplyTo: string;
  isRepost: boolean;
  media: XMedia[];
  quoteMedia: XMedia[];
  picks?: PostPicks;
  heading?: string;
  title?: string;
  preview?: true;
  card?: PostCard;
  audience?: PostAudience;
}

export interface PostPick {
  link: string;
  number: number;
  media: XMedia;
  linked: boolean;
}

export interface PostPicks {
  items: PostPick[];
  all: string;
  account?: {
    cover: string;
    allCount: number;
    stories?: { count: number; link: string };
    analyze: string;
  };
}

export interface XVideoVariant {
  url: string;
  bitrate: number;
  width: number;
  height: number;
  sizeBytes?: number;
  headers?: Record<string, string>;
  stream?: PostStream;
}

export interface PostStream {
  site: string;
  video: SegmentPlan;
  audio?: SegmentPlan;
  hosts: readonly string[];
}

export interface XMedia {
  kind: 'photo' | 'video' | 'gif';
  image: string;
  width: number;
  height: number;
  durationMs: number;
  variants: XVideoVariant[];
  copies?: PhotoCopy[];
}

export interface TimelinePost {
  post: XPost;
  pinned: boolean;
}

export interface XThread {
  focal: XPost;
  replies: XPost[];
  cut?: true;
  account?: { text: string; posts: number };
  pushes?: PushThread;
}

export interface PushLine {
  tag: '推' | '噓' | '→';
  user: string;
  text: string;
  at: number;
}

export interface UnreadPushes {
  after: number;
  count: number;
  tally: { push: number; boo: number; arrow: number };
}

export interface PushThread {
  board: string;
  title: string;
  body: string;
  lines: PushLine[];
  unread?: UnreadPushes;
}

const X_EPOCH_MS = 1_288_834_974_657;
const SNOWFLAKE_TIME_SHIFT = 4_194_304;

function num(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function snowflakeTime(id: string): number {
  if (!/^\d{6,}$/.test(id)) return 0;
  return Math.floor(Number(id) / SNOWFLAKE_TIME_SHIFT) + X_EPOCH_MS;
}

export { formatPostTime } from '../../../shared/postCard';

export function postLink(author: string, id: string): string {
  return `https://x.com/${author || 'i'}/status/${id}`;
}

function expandLinks(text: string, entities: unknown): string {
  let out = text;
  for (const raw of arr(entities)) {
    const entity = obj(raw);
    const short = str(entity?.url);
    const expanded = str(entity?.expanded_url);
    if (short && expanded) out = out.split(short).join(expanded);
  }
  return out;
}

function sliceCodePoints(text: string, range: unknown): string {
  const bounds = arr(range);
  if (bounds.length !== 2 || typeof bounds[0] !== 'number' || typeof bounds[1] !== 'number') return text;
  return Array.from(text).slice(bounds[0], bounds[1]).join('');
}

function articleOf(tweet: Json): Json | undefined {
  return obj(obj(obj(tweet.article)?.article_results)?.result);
}

function articleBody(article: Json): string {
  const blocks = arr(obj(article.content_state)?.blocks)
    .map((raw) => str(obj(raw)?.text).trim())
    .filter(Boolean);
  return blocks.length > 0 ? blocks.join('\n\n') : str(article.plain_text).trim();
}

function articleText(article: Json, fuller: Json | undefined, brief: boolean): string {
  const full = fuller && str(fuller.rest_id) === str(article.rest_id) ? fuller : article;
  const body = (brief ? '' : articleBody(full)) || str(article.preview_text).trim();
  return [str(article.title).trim(), body].filter(Boolean).join('\n\n');
}

function ownText(tweet: Json, fullerArticle?: Json, brief = false): string {
  const article = articleOf(tweet);
  const text = postText(tweet);
  if (!article) return text;
  return [articleText(article, fullerArticle, brief), text].filter(Boolean).join('\n\n');
}

function postText(tweet: Json): string {
  const note = obj(obj(obj(tweet.note_tweet)?.note_tweet_results)?.result);
  const noteText = str(note?.text);
  if (noteText) return expandLinks(noteText, obj(note?.entity_set)?.urls).trim();

  const details = obj(tweet.details);
  if (details && typeof details.full_text === 'string') {
    return expandLinks(sliceCodePoints(details.full_text, details.display_text_range), tweet.url_entities).trim();
  }
  const legacy = obj(tweet.legacy);
  const legacyText = str(legacy?.full_text);
  const sliced = sliceCodePoints(legacyText, legacy?.display_text_range);
  return decodeHtmlEntities(expandLinks(sliced, obj(legacy?.entities)?.urls)).trim();
}

function firstImage(tweet: Json): string {
  for (const raw of arr(tweet.media_entities2)) {
    const url = str(obj(raw)?.media_url_https);
    if (url) return url;
  }
  const legacy = obj(tweet.legacy);
  for (const raw of arr(obj(legacy?.extended_entities)?.media)) {
    const url = str(obj(raw)?.media_url_https);
    if (url) return url;
  }
  const cover = articleCover(tweet);
  if (cover) return cover.image;
  const bindings = arr(obj(obj(tweet.card)?.legacy)?.binding_values);
  for (const key of ['photo_image_full_size_large', 'thumbnail_image_large', 'summary_photo_image_large']) {
    const binding = bindings.map(obj).find((b) => b?.key === key);
    const url = str(obj(obj(binding?.value)?.image_value)?.url);
    if (url) return url;
  }
  return '';
}

const MEDIA_HOSTS: Record<XMedia['kind'] | 'variant', string> = {
  photo: 'pbs.twimg.com',
  video: 'pbs.twimg.com',
  gif: 'pbs.twimg.com',
  variant: 'video.twimg.com',
};

function mediaUrl(value: unknown, host: string): string {
  const raw = str(value);
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && url.hostname === host && !url.username && !url.password && !url.port ? raw : '';
  } catch {
    return '';
  }
}

function variantOf(raw: unknown, fallback: { width: number; height: number }): XVideoVariant | null {
  const variant = obj(raw);
  if (str(variant?.content_type) !== 'video/mp4') return null;
  const url = mediaUrl(variant?.url, MEDIA_HOSTS.variant);
  if (!url) return null;
  const size = /\/(\d{2,5})x(\d{2,5})\//.exec(new URL(url).pathname);
  return {
    url,
    bitrate: num(variant?.bitrate),
    width: size ? Number(size[1]) : fallback.width,
    height: size ? Number(size[2]) : fallback.height,
  };
}

function mediaOf(raw: unknown): XMedia | null {
  const entity = obj(raw);
  const type = str(entity?.type);
  const kind = type === 'photo' ? 'photo' : type === 'video' ? 'video' : type === 'animated_gif' ? 'gif' : null;
  if (!kind) return null;
  const image = mediaUrl(entity?.media_url_https, MEDIA_HOSTS[kind]);
  const original = obj(entity?.original_info);
  const width = num(original?.width);
  const height = num(original?.height);
  const info = obj(entity?.video_info);
  const variants = arr(info?.variants)
    .map((v) => variantOf(v, { width, height }))
    .filter((v): v is XVideoVariant => v !== null)
    .sort((a, b) => b.bitrate - a.bitrate);
  if (kind === 'photo' ? !image : variants.length === 0) return null;
  return { kind, image, width, height, durationMs: num(info?.duration_millis), variants };
}

function articleCover(tweet: Json): XMedia | null {
  const article = articleOf(tweet);
  const cover = obj(obj(article?.cover_media_results)?.result) ?? obj(article?.cover_media);
  const info = obj(cover?.media_info);
  const image = mediaUrl(info?.original_img_url, MEDIA_HOSTS.photo);
  if (!image) return null;
  return { kind: 'photo', image, width: num(info?.original_img_width), height: num(info?.original_img_height), durationMs: 0, variants: [] };
}

function mediaList(tweet: Json): XMedia[] {
  const fresh = arr(tweet.media_entities2);
  const source = fresh.length > 0 ? fresh : arr(obj(obj(tweet.legacy)?.extended_entities)?.media);
  const media = source.map(mediaOf).filter((m): m is XMedia => m !== null);
  const cover = articleCover(tweet);
  return cover && !media.some((m) => m.image === cover.image) ? [...media, cover] : media;
}

function quotedTweet(tweet: Json): Json | null {
  return unwrapTweet(obj(tweet.quoted_tweet_results ?? tweet.quoted_status_result)?.result);
}

function authorOf(tweet: Json): { author: string; name: string } {
  const user = obj(obj(obj(tweet.core)?.user_results)?.result);
  const core = obj(user?.core);
  const legacy = obj(user?.legacy);
  return {
    author: str(core?.screen_name) || str(legacy?.screen_name),
    name: str(core?.name) || str(legacy?.name),
  };
}

function tweetAudience(tweet: Json): PostAudience {
  if (obj(tweet.exclusivityInfo) ?? obj(tweet.exclusivity_info)) return 'restricted';
  const user = obj(obj(obj(tweet.core)?.user_results)?.result);
  const isProtected = obj(user?.privacy)?.protected ?? obj(user?.legacy)?.protected;
  return audienceFromFlag(typeof isProtected === 'boolean' ? !isProtected : undefined);
}

function unwrapTweet(result: unknown): Json | null {
  const node = obj(result);
  if (!node) return null;
  if (node.__typename === 'TweetWithVisibilityResults') {
    const inner = obj(node.tweet);
    return inner && (inner.__typename ?? 'Tweet') === 'Tweet' && typeof inner.rest_id === 'string' ? inner : null;
  }
  if (node.__typename !== 'Tweet' || typeof node.rest_id !== 'string') return null;
  return node;
}

function quoteBlock(quoted: Json | null): string {
  if (!quoted) return '';
  const { author } = authorOf(quoted);
  const text = ownText(quoted, undefined, true);
  if (!text) return '';
  const lines = `${author ? `@${author}: ` : ''}${text}`.split('\n');
  return lines.map((line) => `> ${line}`).join('\n');
}

export function readTweet(result: unknown, fullerArticle?: Json): XPost | null {
  const tweet = unwrapTweet(result);
  if (!tweet) return null;
  const id = tweet.rest_id as string;
  const { author, name } = authorOf(tweet);
  const details = obj(tweet.details);
  const legacy = obj(tweet.legacy);
  const counts = obj(tweet.counts);
  const legacyTime = Date.parse(str(legacy?.created_at));
  const createdAt = num(details?.created_at_ms)
    || (Number.isFinite(legacyTime) ? legacyTime : 0)
    || snowflakeTime(id);
  const quoted = quotedTweet(tweet);
  const quote = quoteBlock(quoted);
  const own = ownText(tweet, fullerArticle);
  return {
    id,
    author,
    name,
    createdAt,
    text: [own, quote].filter(Boolean).join('\n\n'),
    link: postLink(author, id),
    image: firstImage(tweet),
    replyCount: num(counts?.reply_count ?? legacy?.reply_count),
    likeCount: num(counts?.favorite_count ?? legacy?.favorite_count),
    inReplyTo: str(obj(tweet.reply_to_results)?.rest_id) || str(legacy?.in_reply_to_status_id_str),
    isRepost: Boolean(obj(legacy?.retweeted_status_result) ?? obj(tweet.retweeted_tweet_results)),
    media: mediaList(tweet),
    quoteMedia: quoted ? mediaList(quoted) : [],
    audience: combineAudience(quoted ? [tweetAudience(tweet), tweetAudience(quoted)] : [tweetAudience(tweet)]),
  };
}

function findInstructions(node: unknown, depth = 0): unknown[] | null {
  if (depth > 12) return null;
  const o = obj(node);
  if (!o) return null;
  if (Array.isArray(o.instructions)) return o.instructions;
  for (const value of Object.values(o)) {
    const found = findInstructions(value, depth + 1);
    if (found) return found;
  }
  return null;
}

interface Entry {
  post: XPost;
  pinned: boolean;
  inModule: boolean;
}

function kindOf(node: Json | undefined): unknown {
  return node?.__typename ?? node?.type ?? node?.entryType;
}

function tweetIn(holder: Json | undefined, article?: Json): XPost | null {
  const content = obj(holder?.content) ?? obj(holder?.itemContent);
  return readTweet(obj(content?.tweet_results)?.result, article);
}

function entryPosts(entry: unknown, pinned: boolean, article?: Json): Entry[] {
  const content = obj(obj(entry)?.content);
  if (!content) return [];
  if (kindOf(content) === 'TimelineTimelineModule' || content.entryType === 'TimelineTimelineModule') {
    return arr(content.items).flatMap((raw) => {
      const post = tweetIn(obj(obj(raw)?.item), article);
      return post ? [{ post, pinned, inModule: true }] : [];
    });
  }
  const post = tweetIn(content, article);
  return post ? [{ post, pinned, inModule: false }] : [];
}

function timelineEntries(data: unknown, article?: Json): Entry[] {
  const out: Entry[] = [];
  for (const raw of findInstructions(data) ?? []) {
    const instruction = obj(raw);
    const kind = kindOf(instruction);
    if (kind === 'TimelinePinEntry') out.push(...entryPosts(instruction?.entry, true, article));
    if (kind === 'TimelineAddEntries') {
      for (const entry of arr(instruction?.entries)) out.push(...entryPosts(entry, false, article));
    }
  }
  return out;
}

function sameHandle(a: unknown, b: string): boolean {
  return typeof a === 'string' && a.toLowerCase() === b.toLowerCase();
}

export function readProfilePosts(results: XGraphqlResult[], handle: string): TimelinePost[] | null {
  for (const result of results) {
    if ('focalTweetId' in result.variables) continue;
    const named = typeof result.variables.screenName === 'string';
    if (named && !sameHandle(result.variables.screenName, handle)) continue;
    if (!findInstructions(result.data)) continue;
    const entries = timelineEntries(result.data);
    if (!named && !entries.some((entry) => sameHandle(entry.post.author, handle))) continue;
    return entries.map(({ post, pinned }) => ({ post, pinned }));
  }
  return null;
}

export interface XTrend {
  name: string;
  context: string;
  volume: string;
  link: string;
}

function searchLink(query: string): string {
  return `https://x.com/search?q=${encodeURIComponent(query)}&src=trend_click&vertical=trends`;
}

interface RankedTrend extends XTrend {
  rank: number;
}

function readTrend(node: Json): RankedTrend | null {
  const name = str(node.name).trim();
  if (!name) return null;
  const meta = obj(node.trend_metadata) ?? obj(node.trendMetadata);
  const context = str(meta?.domain_context) || str(meta?.domainContext) || str(node.domain_context);
  const volume = str(meta?.meta_description) || str(meta?.metaDescription) || str(node.meta_description);
  const rank = num(node.rank);
  return { name, context: context.trim(), volume: volume.trim(), link: searchLink(name), rank };
}

function collectTrends(node: unknown, out: RankedTrend[], depth = 0): void {
  if (depth > 40) return;
  if (Array.isArray(node)) {
    for (const item of node) collectTrends(item, out, depth + 1);
    return;
  }
  const o = obj(node);
  if (!o) return;
  if (kindOf(o) === 'TimelineTrend' || o.itemType === 'TimelineTrend') {
    const trend = readTrend(o);
    if (trend) out.push(trend);
    return;
  }
  for (const value of Object.values(o)) collectTrends(value, out, depth + 1);
}

function isTrendingTimeline(result: XGraphqlResult): boolean {
  return typeof result.variables.timelineId === 'string';
}

export function hasTrendingTimeline(results: XGraphqlResult[]): boolean {
  return results.some((result) => isTrendingTimeline(result) && (readTrends([result])?.length ?? 0) > 0);
}

export function readTrends(results: XGraphqlResult[]): XTrend[] | null {
  const timeline = results.filter(isTrendingTimeline);
  const source = timeline.length > 0 ? timeline : results;
  const found: RankedTrend[] = [];
  for (const result of source) collectTrends(result.data, found);
  if (found.length === 0) return null;
  const ranked = found.every((trend) => trend.rank > 0)
    ? [...found].sort((a, b) => a.rank - b.rank)
    : found;
  const seen = new Set<string>();
  return ranked
    .filter((trend) => {
      const key = trend.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(({ name, context, volume, link }) => ({ name, context, volume, link }));
}

export function readSearchPosts(results: XGraphqlResult[]): XPost[] | null {
  let found = false;
  const seen = new Set<string>();
  const posts: XPost[] = [];
  for (const result of results) {
    if (typeof result.variables.rawQuery !== 'string' || !findInstructions(result.data)) continue;
    found = true;
    for (const { post } of timelineEntries(result.data)) {
      if (seen.has(post.id)) continue;
      seen.add(post.id);
      posts.push(post);
    }
  }
  return found ? posts : null;
}

export function readThread(results: XGraphqlResult[], focalId: string): XThread | null {
  let focal: XPost | undefined;
  const seen = new Set<string>([focalId]);
  const replies: XPost[] = [];
  const article = fullArticle(results, focalId);
  for (const result of results) {
    if (result.variables.focalTweetId !== focalId) continue;
    const entries = timelineEntries(result.data, article);
    focal ??= entries.find((e) => e.post.id === focalId)?.post;
    for (const { post, inModule } of entries) {
      if (!inModule || seen.has(post.id)) continue;
      seen.add(post.id);
      replies.push(post);
    }
  }
  return focal ? { focal, replies } : null;
}

function isAboutPost(result: XGraphqlResult, focalId: string): boolean {
  return result.variables.focalTweetId === focalId || result.variables.restId === focalId;
}

function findFullArticle(node: unknown, depth = 0): Json | undefined {
  if (depth > 16) return undefined;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findFullArticle(item, depth + 1);
      if (found) return found;
    }
    return undefined;
  }
  const o = obj(node);
  if (!o) return undefined;
  const article = obj(obj(o.article_results)?.result);
  if (article && articleBody(article)) return article;
  for (const value of Object.values(o)) {
    const found = findFullArticle(value, depth + 1);
    if (found) return found;
  }
  return undefined;
}

function fullArticle(results: XGraphqlResult[], focalId: string): Json | undefined {
  for (const result of results) {
    if (result.variables.restId !== focalId) continue;
    const found = findFullArticle(result.data);
    if (found) return found;
  }
  return undefined;
}

const HIDDEN_POST_KINDS = new Set(['TweetTombstone', 'TweetUnavailable', 'TimelineTombstone']);

function hiddenUnder(node: unknown, ours: boolean, focalId: string, depth: number): boolean {
  if (depth > 24) return false;
  if (Array.isArray(node)) return node.some((item) => hiddenUnder(item, ours, focalId, depth + 1));
  const o = obj(node);
  if (!o) return false;
  const entryId = o.entryId ?? o.entry_id;
  if (typeof entryId === 'string') {
    if (entryId !== `tweet-${focalId}`) return false;
    ours = true;
  }
  const kind = str(o.__typename) || str(o.itemType);
  if (kind === 'Tweet' || kind === 'TweetWithVisibilityResults') return false;
  if (ours && HIDDEN_POST_KINDS.has(kind)) return true;
  const result = obj(o.result);
  if (result && o.rest_id === focalId && HIDDEN_POST_KINDS.has(str(result.__typename))) return true;
  return Object.values(o).some((value) => hiddenUnder(value, ours, focalId, depth + 1));
}

export function isHiddenPost(results: XGraphqlResult[], focalId: string): boolean {
  return results.some((result) => isAboutPost(result, focalId)
    && hiddenUnder(result.data, result.variables.restId === focalId, focalId, 0));
}
