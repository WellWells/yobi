import { load, type Cheerio, type CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import { isLinkedInHost, parseLinkedInUrl, type LinkedInLink } from '../../../shared/linkSites/linkedInLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import { linkedInDocument, type LinkedInDocument } from './linkedInDocument';
import { linkedInMediaUrl, linkedInVideoUrl } from './linkedInMedia';
import { quoteBlock } from './mastodonStatus';
import type { XMedia, XPost, XVideoVariant } from './xPosts';

const POST_TYPES: ReadonlySet<string> = new Set(['SocialMediaPosting', 'DiscussionForumPosting', 'VideoObject']);

export const LINKEDIN_TRANSCRIPT_MAX_CHARS = 8_000;

export interface LinkedInPage {
  post: XPost;
  comments: XPost[];
  reshare: boolean;
  transcript: string;
  document: LinkedInDocument | null;
}

function postNode($: CheerioAPI): Json | null {
  for (const script of $('script[type="application/ld+json"]').toArray()) {
    try {
      const node = obj(JSON.parse($(script).text()));
      if (node && POST_TYPES.has(str(node['@type']))) return node;
    } catch {
    }
  }
  return null;
}

function likesOf(stats: unknown): number {
  const list = Array.isArray(stats) ? stats : [stats];
  const likes = list.map(obj).find((stat) => /LikeAction$/.test(str(stat?.interactionType)));
  return num(likes?.userInteractionCount);
}

function timeOf(value: unknown): number {
  const at = Date.parse(str(value));
  return Number.isFinite(at) ? at : 0;
}

function handleOf(url: unknown): string {
  try {
    const found = /^\/(?:in|company|school|showcase)\/([^/]+)/.exec(new URL(str(url)).pathname);
    return found ? decodeURIComponent(found[1]) : '';
  } catch {
    return '';
  }
}

export function isoDurationMs(value: unknown): number {
  const found = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(str(value));
  if (!found) return 0;
  return Math.round((Number(found[1] ?? 0) * 3_600 + Number(found[2] ?? 0) * 60 + Number(found[3] ?? 0)) * 1_000);
}

function photosOf(image: unknown): XMedia[] {
  const list = Array.isArray(image) ? image : [image];
  return list.flatMap((raw) => {
    const url = linkedInMediaUrl(obj(raw)?.url);
    return url ? [{ kind: 'photo' as const, image: url, width: 0, height: 0, durationMs: 0, variants: [] }] : [];
  });
}

function jsonAttr(value: string | undefined): unknown {
  try {
    return JSON.parse(value ?? '');
  } catch {
    return undefined;
  }
}

function videoOf(article: Cheerio<Element>, node: Json): XMedia | null {
  const player = article.find('video[data-sources]').first();
  const variants: XVideoVariant[] = arr(jsonAttr(player.attr('data-sources'))).flatMap((raw) => {
    const source = obj(raw);
    const url = linkedInVideoUrl(source?.src);
    if (!url || str(source?.type) !== 'video/mp4') return [];
    return [{ url, bitrate: num(source?.['data-bitrate']), ...videoSize(url, player.attr('data-aspect-ratio'), node) }];
  });
  if (variants.length === 0) {
    const url = linkedInVideoUrl(node.contentUrl);
    if (!url) return null;
    variants.push({ url, bitrate: 0, ...videoSize(url, undefined, node) });
  }
  variants.sort((a, b) => b.bitrate - a.bitrate || b.height - a.height);
  return {
    kind: 'video',
    image: linkedInMediaUrl(player.attr('data-poster-url')) || linkedInMediaUrl(node.thumbnailUrl),
    width: variants[0].width,
    height: variants[0].height,
    durationMs: isoDurationMs(node.duration),
    variants,
  };
}

function videoSize(url: string, ratio: string | undefined, node: Json): { width: number; height: number } {
  const upload = { width: num(node.width), height: num(node.height) };
  const named = Number(/\/mp4-(\d{3,4})p/.exec(url)?.[1] ?? 0);
  const shape = Number(ratio) || (upload.height > 0 ? upload.width / upload.height : 0);
  if (named <= 0 || shape <= 0) return upload;
  const ceiling = Math.min(upload.width, upload.height) || named;
  const short = Math.min(named, ceiling);
  const long = Math.round((short * Math.max(shape, 1 / shape)) / 2) * 2;
  return shape >= 1 ? { width: long, height: short } : { width: short, height: long };
}

function cardTarget(article: Cheerio<Element>): string {
  const href = article.find('a[data-tracking-control-name$="feed-article-content"]').first().attr('href') ?? '';
  try {
    const url = new URL(href);
    const redirect = isLinkedInHost(url.hostname) && url.pathname === '/redir/redirect';
    const target = new URL(redirect ? url.searchParams.get('url') ?? '' : href);
    if (target.protocol !== 'https:' && target.protocol !== 'http:') return '';
    if (isLinkedInHost(target.hostname)) target.search = '';
    return target.toString();
  } catch {
    return '';
  }
}

function commentsOf(node: Json, post: XPost): XPost[] {
  return arr(node.comment).flatMap((raw, index) => {
    const comment = obj(raw);
    const text = str(comment?.text).trim();
    if (!comment || !text) return [];
    const author = obj(comment.author) ?? obj(comment.creator);
    const link = str(comment.url);
    return [{
      id: /(?:,|%2C)(\d+)\)$/i.exec(link)?.[1] ?? `${post.id}-${index + 1}`,
      author: handleOf(author?.url),
      name: str(author?.name).trim(),
      createdAt: timeOf(comment.datePublished),
      text,
      link: link.startsWith(post.link) ? link : post.link,
      image: '',
      replyCount: 0,
      likeCount: likesOf(comment.interactionStatistic),
      inReplyTo: post.id,
      isRepost: false,
      media: [],
      quoteMedia: [],
    }];
  });
}

export function linkedInPage(html: string, link: LinkedInLink): LinkedInPage | null {
  const $ = load(html);
  const node = postNode($);
  if (!node) return null;
  const article = $('article').first();
  const canonical = parseLinkedInUrl(str(node['@id'])) ?? link;
  const author = obj(node.author) ?? obj(node.creator);
  const original = obj(node.sharedContent);

  const video = videoOf(article, node);
  const media = video ? [video] : photosOf(node.image);
  const document = linkedInDocument(jsonAttr(article.find('iframe[data-native-document-config]').first().attr('data-native-document-config')));
  const own = (str(node.articleBody) || str(node.description)).trim();
  const title = str(node.text).trim() || document?.title || '';
  const attached = [title && !own.includes(title) ? title : '', cardTarget(article)].filter(Boolean).join('\n');
  const originalName = str(obj(original?.author)?.name).trim();
  const originalText = [str(original?.headline).trim(), attached].filter(Boolean).join('\n\n');
  const quoted = original && (originalName || originalText) ? quoteBlock(originalName, originalText) : attached;

  const post: XPost = {
    id: canonical.id,
    author: handleOf(author?.url),
    name: str(author?.name).trim(),
    createdAt: timeOf(node.datePublished),
    text: [own, quoted].filter(Boolean).join('\n\n'),
    link: canonical.url,
    image: media[0]?.image ?? '',
    replyCount: num(node.commentCount),
    likeCount: likesOf(node.interactionStatistic),
    inReplyTo: '',
    isRepost: false,
    media: original ? [] : media,
    quoteMedia: original ? media : [],
  };
  return {
    post,
    comments: commentsOf(node, post),
    reshare: original !== undefined,
    transcript: str(node.transcript).trim().slice(0, LINKEDIN_TRANSCRIPT_MAX_CHARS),
    document,
  };
}
