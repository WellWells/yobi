import { decodeHtmlEntities } from '../../htmlEntities';
import { arr, obj, str, type Json } from './jsonPick';
import { audienceFromFlag, combineAudience, type PostAudience } from './postAudience';
import type { XPost, XVideoVariant, XMedia } from './postTypes';

const X_EPOCH_MS = 1_288_834_974_657;
const SNOWFLAKE_TIME_SHIFT = 4_194_304;

export function num(value: unknown): number {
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

export function articleBody(article: Json): string {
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
