import type { PhotoCopy } from '../../../shared/xMedia';
import { tumblrPostUrl } from '../../../shared/linkSites/tumblrLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import { tumblrBlocksText, tumblrQuote } from './tumblrText';
import type { XMedia, XPost } from './xPosts';

/*
 * Parsing a Tumblr post page as a visitor gets it: the post is in the page's own state
 * (`___INITIAL_STATE___`). A post is its blocks (`content`) after the chain it reblogs (`trail`,
 * oldest first); an answered question's blocks are marked in `layout`.
 */

/** Where Tumblr keeps its media (`64.media.tumblr.com`, `va.media.tumblr.com` for older videos). */
export function isTumblrMediaHost(host: string): boolean {
  return /^(?:\d+|va)\.media\.tumblr\.com$/i.test(host);
}

/** An https URL on a Tumblr media host; "" for anything else. */
function mediaUrl(value: unknown): string {
  try {
    const url = new URL(str(value).trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    return isTumblrMediaHost(url.hostname) ? url.toString() : '';
  } catch {
    return '';
  }
}

/** The same file in another form: Tumblr answers a media address by its extension. */
function asExtension(url: string, from: RegExp, to: string): string {
  return url.replace(from, to);
}

/** A still's address: a GIF's or a WebP's first frame is also there as a JPEG. A GIF of before 2019 has only a still `.gif`. */
function posterUrl(poster: Json | undefined): string {
  return asExtension(pictureUrl(mediaUrl(poster?.url)), /\.(?:gifv|webp)$/i, '.jpg');
}

/** A PNG is offered as `.pnj`, a JPEG under an extension nothing else knows: the PNG itself is there as `.png`. */
function pictureUrl(url: string): string {
  return asExtension(url, /\.pnj$/i, '.png');
}

/** An image block's uncropped sizes, the original first (marked, else the widest). */
function imageSizes(block: Json): Json[] {
  const sizes = arr(block.media).flatMap((raw) => {
    const size = obj(raw);
    return size && size.cropped !== true && mediaUrl(size.url) && num(size.width) > 0 && num(size.height) > 0 ? [size] : [];
  });
  return sizes.sort((a, b) => Number(b.hasOriginalDimensions === true) - Number(a.hasOriginalDimensions === true) || num(b.width) - num(a.width));
}

/**
 * A picture with its sizes, or a GIF as the silent mp4 Tumblr keeps of it. A WebP is read as its
 * JPEG still, which every chat takes.
 */
function imageMedia(block: Json): XMedia | null {
  const sizes = imageSizes(block);
  const original = sizes.at(0);
  if (!original) return null;
  const url = mediaUrl(original.url);
  const width = num(original.width);
  const height = num(original.height);
  if (/\.gifv$/i.test(url)) {
    return {
      kind: 'gif',
      image: posterUrl(obj(original.poster)),
      width,
      height,
      durationMs: 0,
      variants: [{ url: asExtension(url, /\.gifv$/i, '.mp4'), bitrate: 0, width, height }],
    };
  }
  const copies: PhotoCopy[] = sizes.map((size) => {
    const address = mediaUrl(size.url);
    const still = /\.webp$/i.test(address) ? posterUrl(obj(size.poster)) : '';
    return { url: still || pictureUrl(address), width: num(size.width), height: num(size.height) };
  });
  return { kind: 'photo', image: copies[0].url, width, height, durationMs: 0, variants: [], copies };
}

/** A video file's height as its address says it (`/s720/`, `_720.mp4`); 0 when it does not. */
function markedHeight(url: string): number {
  return Number(/\/s(\d{3,4})\//.exec(url)?.[1] ?? /_(\d{3,4})\.\w+$/.exec(url)?.[1] ?? 0);
}

/**
 * A video's length: seconds today, milliseconds in an older post (50000 measured for 50 s). Tumblr
 * takes no video anywhere near 1,000 seconds.
 */
function durationMs(duration: unknown): number {
  const value = Math.max(num(duration), 0);
  return Math.round(value < 1_000 ? value * 1_000 : value);
}

/** A video kept by Tumblr: the size the page plays and, when there is one, the smaller file beside it. */
function videoMedia(block: Json): XMedia | null {
  if (block.provider !== 'tumblr') return null;
  const media = obj(block.media);
  const width = num(media?.width);
  const height = num(media?.height);
  const urls = [...new Set([mediaUrl(media?.url), mediaUrl(block.url)])].filter(Boolean);
  if (urls.length === 0) return null;
  const variants = urls.map((url) => {
    // The size given is the upload's; the file's own is in its address, or unknown.
    const shown = Math.min(markedHeight(url), height);
    return { url, bitrate: 0, width: height > 0 ? Math.round(width * shown / height) : 0, height: shown };
  });
  return {
    kind: 'video',
    image: posterUrl(obj(arr(block.poster)[0])),
    width,
    height,
    durationMs: durationMs(block.duration),
    variants,
  };
}

function blocksMedia(blocks: readonly Json[]): XMedia[] {
  return blocks.flatMap((block) => {
    const media = block.type === 'image' ? imageMedia(block) : block.type === 'video' ? videoMedia(block) : null;
    return media ? [media] : [];
  });
}

/** The first picture of a link's or an embedded video's card. */
function cardImage(blocks: readonly Json[]): string {
  for (const block of blocks) {
    const url = posterUrl(obj(arr(block.poster)[0]));
    if (url) return url;
  }
  return '';
}

/** One post's own part, or one entry of a chain: what was asked, and the rest. */
interface Part {
  ask: string;
  askMedia: XMedia[];
  text: string;
  media: XMedia[];
  card: string;
  empty: boolean;
}

function readPart(node: Json): Part {
  const blocks = arr(node.content).map((raw) => obj(raw) ?? {});
  const ask = arr(node.layout).map(obj).find((layout) => layout?.type === 'ask');
  const asked = new Set(arr(ask?.blocks));
  const question = blocks.filter((_, index) => asked.has(index));
  const rest = blocks.filter((_, index) => !asked.has(index));
  // Someone asking without a name has no blog here.
  const asker = str(obj(obj(ask?.attribution)?.blog)?.name);
  return {
    ask: tumblrQuote(asker, tumblrBlocksText(question)),
    askMedia: blocksMedia(question),
    text: tumblrBlocksText(rest),
    media: blocksMedia(rest),
    card: cardImage(rest),
    empty: blocks.length === 0,
  };
}

/** A part's words as its own post: what was asked as a quote, then the answer. */
function partText(part: Part): string {
  return [part.ask, part.text].filter(Boolean).join('\n\n');
}

interface Entry {
  part: Part;
  blog: string;
  title: string;
  /** The entry's own post; "" when its blog is gone. */
  id: string;
  createdAt: number;
}

function readEntry(raw: unknown): Entry {
  const node = obj(raw) ?? {};
  const blog = obj(node.blog);
  const post = obj(node.post);
  return {
    part: readPart(node),
    blog: str(blog?.name) || str(node.brokenBlogName),
    title: str(blog?.title),
    id: blog ? str(post?.id) : '',
    createdAt: num(post?.timestamp) * 1_000,
  };
}

/** An entry under the post that reblogs it: what it was asked, then what it says. */
function entryQuote({ blog, part }: Entry): string {
  return [part.ask, tumblrQuote(blog, part.text)].filter(Boolean).join('\n\n');
}

function tagLine(post: Json): string {
  return arr(post.tags).map((tag) => str(tag).trim()).filter(Boolean).map((tag) => `#${tag}`).join(' ');
}

/**
 * The post: the chain it reblogs, each entry as "> blog: text", then its own words and tags. A
 * reblog that adds nothing to a single post is read as that post (`isRepost`), under its blog and
 * link; one that adds nothing to a chain stays the reblogging blog's, the chain its text.
 */
export function tumblrPost(post: Json): XPost {
  const own = readPart(post);
  const trail = arr(post.trail).map(readEntry);
  const pure = own.empty && trail.length > 0;
  const shared = pure && trail.length === 1 && trail[0].blog && trail[0].id ? trail[0] : null;
  const part = shared?.part ?? own;
  const chain = shared ? [] : trail;
  const author = shared?.blog || tumblrPostBlog(post);
  const id = shared?.id || str(post.idString) || str(post.id);
  const media = part.media;
  const quoteMedia = [...chain.flatMap((entry) => [...entry.part.askMedia, ...entry.part.media]), ...part.askMedia];
  const first = media[0] ?? quoteMedia[0];
  return {
    id,
    author,
    name: (shared ? shared.title : str(obj(post.blog)?.title)) || author,
    createdAt: (shared && shared.createdAt) || num(post.timestamp) * 1_000,
    // A reblog's tags are the reblogging blog's: not the shared post's.
    text: [...chain.map(entryQuote), partText(part), shared ? '' : tagLine(post)].filter(Boolean).join('\n\n'),
    link: tumblrPostUrl(author, id),
    image: first?.image || part.card || chain.find((entry) => entry.part.card)?.part.card || '',
    // A reblog's counts are its first post's, as the site shows them.
    replyCount: num(post.replyCount),
    likeCount: num(post.likeCount),
    inReplyTo: '',
    isRepost: pure,
    media,
    quoteMedia,
  };
}

const STATE_RE = /<script[^>]*\bid="___INITIAL_STATE___"[^>]*>([\s\S]*?)<\/script>/;

/** The blog the post is on now, as its own page names it: not always the link's, after a rename. */
export function tumblrPostBlog(post: Json): string {
  return str(post.blogName) || str(obj(post.blog)?.name);
}

/** What a post's address holds: the post, no such post, or (null) a page that is neither. */
export function readTumblrPage(html: string, id: string): { post: Json | null; missing: boolean } | null {
  let state: Json | undefined;
  try {
    state = obj(JSON.parse(STATE_RE.exec(html)?.[1] ?? ''));
  } catch {
    return null;
  }
  const route = obj(state?.PeeprRoute);
  if (!route) return null;
  // The page of a post that is not there answers 200 and says so here.
  if (route.postPermalinkIsMissing === true) return { post: null, missing: true };
  // A reblog's `canonicalUrl` names the post it reblogs: only its id says which post this is.
  const post = arr(obj(route.initialTimeline)?.objects).map(obj).find((node) => node?.objectType === 'post' && node.idString === id);
  return post && Array.isArray(post.content) ? { post, missing: false } : null;
}
