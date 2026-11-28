import { compactPreview } from '../../../shared/textBudget';
import type { PhotoCopy } from '../../../shared/xMedia';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';

/*
 * A Dcard post is read from, in order: the page's Next.js data, the v2 posts API, the page's
 * `SocialMediaPosting` ld+json, then its head; comments come from the v3 comments API.
 */

/**
 * A comment's length in the analysis: 130 of Dcard's at full length could fill Gemini's web input
 * (32,000 characters signed out) on their own; the most-liked come first, so a cut tail loses the least.
 */
export const COMMENT_MAX_CHARS = 300;

/** Dcard's own media host; anything else in a post's data is not fetched. */
export function isDcardMediaHost(host: string): boolean {
  return /^megapx(?:-assets)?\.dcard\.tw$/i.test(host);
}

/** An https URL on Dcard's media host, as written; "" for anything else. */
export function dcardMediaUrl(value: unknown): string {
  try {
    const url = new URL(str(value));
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    return isDcardMediaHost(url.hostname) ? url.toString() : '';
  } catch {
    return '';
  }
}

/** The long sides megapx resizes a picture to (`<base>/<n>`). */
const COPY_SIDES = [640, 1280] as const;

/** A picture's base (`…/images/<uuid>`): its URL without the size, for the resized copies. */
function pictureBase(url: string): string {
  const found = /^(https:\/\/[^/]+\/images\/[0-9a-f-]{36})(?:\/|$)/i.exec(url);
  return found?.[1] ?? '';
}

/** The resized copies of a picture of `width`×`height`, smaller than the original only. */
function pictureCopies(url: string, width: number, height: number): PhotoCopy[] {
  const base = pictureBase(url);
  const long = Math.max(width, height);
  if (!base || long <= 0) return [];
  const copies = COPY_SIDES.filter((side) => side < long).map((side) => ({
    url: `${base}/${side}`,
    width: Math.round(width * side / long),
    height: Math.round(height * side / long),
  }));
  return [...copies, { url, width, height }];
}

function photo(url: string, width: number, height: number): XMedia {
  const copies = pictureCopies(url, width, height);
  return { kind: 'photo', image: url, width, height, durationMs: 0, variants: [], ...(copies.length > 0 ? { copies } : {}) };
}

/** The post's pictures and videos, in order: each `image/megapx` and `video/megapx` once. */
export function dcardMedia(mediaMeta: unknown): XMedia[] {
  const seen = new Set<string>();
  const out: XMedia[] = [];
  for (const raw of arr(mediaMeta)) {
    const meta = obj(raw);
    const type = str(meta?.type);
    const url = dcardMediaUrl(meta?.url);
    if (!meta || !url || seen.has(url)) continue;
    const width = num(meta.width);
    const height = num(meta.height);
    if (type === 'image/megapx') {
      seen.add(url);
      out.push(photo(url, width, height));
    } else if (type === 'video/megapx') {
      seen.add(url);
      const poster = dcardMediaUrl(meta.thumbnail);
      out.push({
        kind: 'video',
        image: poster,
        width,
        height,
        durationMs: Math.round(num(meta.duration) * 1_000),
        variants: [{ url, bitrate: 0, width, height }],
      });
    }
  }
  return out;
}

/** Epoch ms of an ISO time; 0 when there is none. */
function time(value: unknown): number {
  const ms = Date.parse(str(value));
  return Number.isFinite(ms) ? ms : 0;
}

const MEDIA_LINK = /https:\/\/megapx(?:-assets)?\.dcard\.tw\/\S+/gi;

/**
 * The body as read: the media links Dcard writes inline dropped (the pictures and videos go as
 * files), runs of blank lines closed up.
 */
function bodyText(content: string): string {
  return content
    .replace(MEDIA_LINK, '')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * The body as Dcard's newer editor keeps it: the post's `fragments` blocks in order (a paragraph's
 * `text`, a link's `url`), one line apart as `content` writes them. Its posts may carry only the
 * first media link in `content`.
 */
function fragmentsText(fragments: unknown): string {
  return arr(fragments)
    .map((raw) => {
      const block = obj(raw);
      return str(block?.text) || str(block?.url);
    })
    .filter(Boolean)
    .join('\n');
}

/** The fuller of the post's two bodies, `content` and its `fragments`, as read. */
function postBody(post: Json): string {
  const content = bodyText(str(post.content));
  const fragments = bodyText(fragmentsText(post.fragments));
  return fragments.length > content.length ? fragments : content;
}

function withTitle(title: string, body: string): string {
  return [title.trim(), body].filter(Boolean).join('\n\n');
}

/** Who posted, as Dcard shows it: the persona's nickname, else the school (anonymous posts show only that). */
function posterName(post: Json): string {
  return str(post.personaNickname).trim() || str(post.school).trim() || str(post.department).trim();
}

/** The post's own link: under its forum when the answer says which, else the link that was read. */
function postLink(post: Json, id: string, fallback: string): string {
  const forum = str(post.forumAlias);
  return /^[A-Za-z0-9_.-]{1,40}$/.test(forum) ? `https://www.dcard.tw/f/${forum.toLowerCase()}/p/${id}` : fallback;
}

/**
 * The post in a `/service/api/v2/posts/<id>` answer; null when it is not one (an error body,
 * another post's id).
 */
export function dcardPostFromApi(answer: unknown, id: string, link: string): XPost | null {
  const post = obj(answer);
  if (!post || String(post.id ?? '') !== id) return null;
  const title = str(post.title);
  const body = postBody(post);
  if (!title && !str(post.content) && !body) return null;
  const media = dcardMedia(post.mediaMeta);
  return {
    id,
    author: str(post.personaUid).trim(),
    name: posterName(post),
    createdAt: time(post.createdAt),
    text: withTitle(title, body),
    link: postLink(post, id, link),
    image: media[0]?.image ?? '',
    // Replies included, as the page shows it: `commentCount` counts the top-level ones only.
    replyCount: num(post.totalCommentCount) || num(post.commentCount),
    likeCount: num(post.likeCount),
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia: [],
  };
}

/**
 * The post in the page's own Next.js data (the `__NEXT_DATA__` script's text): the React Query
 * entry `["post", "<id>", …]` the server rendered into the page, the same record the v2 API
 * answers. Null when the text is not JSON or holds no such entry with that post.
 */
export function dcardPostFromNextData(text: string, id: string, link: string): XPost | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  return postInQueries(arr(obj(obj(obj(data)?.props)?.dehydratedState)?.queries), id, link);
}

function postInQueries(queries: unknown[], id: string, link: string, resolve: (value: unknown) => unknown = (value) => value): XPost | null {
  for (const raw of queries) {
    const query = obj(raw);
    const key = arr(query?.queryKey);
    if (key[0] === 'post' && String(key[1] ?? '') === id) return dcardPostFromApi(resolve(obj(query?.state)?.data), id, link);
  }
  return null;
}

/** One row of a Flight stream: a text row's text as sent, or another row's JSON text. */
interface FlightRow {
  text: string;
  isText: boolean;
}

/** The string index `bytes` UTF-8 bytes on from `start`. */
function pastUtf8Bytes(text: string, start: number, bytes: number): number {
  let index = start;
  let left = bytes;
  while (left > 0 && index < text.length) {
    const point = text.codePointAt(index) ?? 0;
    left -= point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x1_0000 ? 3 : 4;
    index += point > 0xffff ? 2 : 1;
  }
  return index;
}

/**
 * The stream's rows by id, framed the way React Flight frames them: `<hex>:<payload>` up to the
 * newline, except a text row `<hex>:T<hex byte length>,<text>`, which runs exactly that many UTF-8
 * bytes (newlines and all) with nothing after it. So the stream is never split on newlines alone:
 * a text row's newlines would cut it, and the row after it would start mid-line.
 */
function flightRows(stream: string): Map<string, FlightRow> {
  const rows = new Map<string, FlightRow>();
  const head = /([0-9a-f]+):(?:T([0-9a-f]+),)?/y;
  let at = 0;
  while (at < stream.length) {
    head.lastIndex = at;
    const found = head.exec(stream);
    const start = head.lastIndex;
    if (found?.[2] !== undefined) {
      const end = pastUtf8Bytes(stream, start, Number.parseInt(found[2], 16));
      rows.set(found[1], { text: stream.slice(start, end), isText: true });
      at = end;
      continue;
    }
    const newline = stream.indexOf('\n', found ? start : at);
    const end = newline < 0 ? stream.length : newline;
    if (found) rows.set(found[1], { text: stream.slice(start, end), isText: false });
    at = end + 1;
  }
  return rows;
}

/**
 * A value of the stream with its references followed: `"$<hex>"` is the row of that id (a long
 * string is sent as its own text row and written as such a reference), `"$$…"` a string that
 * starts with `$`. A reference to no row in the stream reads as "", never as the reference itself.
 */
function resolveFlight(value: unknown, rows: Map<string, FlightRow>, depth = 0): unknown {
  if (depth > 20) return undefined;
  if (typeof value === 'string') {
    if (value.startsWith('$$')) return value.slice(1);
    const ref = /^\$([0-9a-f]+)$/.exec(value);
    if (!ref) return value;
    const row = rows.get(ref[1]);
    if (!row) return '';
    if (row.isText) return row.text;
    try {
      return resolveFlight(JSON.parse(row.text), rows, depth + 1);
    } catch {
      return '';
    }
  }
  if (Array.isArray(value)) return value.map((item) => resolveFlight(item, rows, depth + 1));
  const record = obj(value);
  if (!record) return value;
  return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, resolveFlight(item, rows, depth + 1)]));
}

/** Every `queries` list anywhere under a parsed row of the stream. */
function queryListsIn(node: unknown): unknown[][] {
  if (Array.isArray(node)) return node.flatMap(queryListsIn);
  const record = obj(node);
  if (!record) return [];
  const here = Array.isArray(record.queries) ? [record.queries as unknown[]] : [];
  return [...here, ...Object.values(record).flatMap(queryListsIn)];
}

/**
 * The same post where Dcard's newer pages keep it: the script stream `self.__next_f` (whole, as
 * the page script hands it back), with the React Query state inside one of its rows. Every row
 * with the post's key is tried: on a persona's link the route tree (`"@x","post","<id>"`) comes
 * first and holds no query.
 */
export function dcardPostFromFlight(flight: string, id: string, link: string): XPost | null {
  const rows = flightRows(flight);
  for (const row of rows.values()) {
    if (row.isText || !row.text.includes(flightPostKey(id))) continue;
    try {
      for (const queries of queryListsIn(JSON.parse(row.text))) {
        const post = postInQueries(queries, id, link, (value) => resolveFlight(value, rows));
        if (post) return post;
      }
    } catch {
      // A row that is not JSON holds no post.
    }
  }
  return null;
}

/** How the post's query key reads in the stream. */
export function flightPostKey(id: string): string {
  return `"post","${id}"`;
}

/** A schema.org count by its interaction type (`LikeAction`, `CommentAction`). */
function interactionCount(posting: Json, action: string): number {
  for (const raw of arr(posting.interactionStatistic)) {
    const stat = obj(raw);
    const type = str(stat?.interactionType) || str(obj(stat?.interactionType)?.['@type']);
    if (stat && type.endsWith(action)) return num(stat.userInteractionCount);
  }
  return 0;
}

/** An ld+json image: a URL, or an `ImageObject` with `url`/`contentUrl`. */
function ldImageUrl(value: unknown): string {
  if (typeof value === 'string') return dcardMediaUrl(value);
  const image = obj(value);
  return dcardMediaUrl(image?.contentUrl) || dcardMediaUrl(image?.url);
}

function ldMedia(posting: Json): XMedia[] {
  const images = Array.isArray(posting.image) ? posting.image : posting.image ? [posting.image] : [];
  const out: XMedia[] = images.flatMap((raw): XMedia[] => {
    const url = ldImageUrl(raw);
    if (!url) return [];
    const image = obj(raw);
    return [photo(url, num(image?.width), num(image?.height))];
  });
  const videos = Array.isArray(posting.video) ? posting.video : posting.video ? [posting.video] : [];
  for (const raw of videos) {
    const video = obj(raw);
    const url = dcardMediaUrl(video?.contentUrl);
    if (!video || !url) continue;
    const thumbnail = Array.isArray(video.thumbnailUrl) ? video.thumbnailUrl[0] : video.thumbnailUrl;
    out.push({
      kind: 'video', image: dcardMediaUrl(thumbnail), width: num(video.width), height: num(video.height),
      durationMs: 0, variants: [{ url, bitrate: 0, width: num(video.width), height: num(video.height) }],
    });
  }
  return out;
}

function authorName(value: unknown): string {
  const author = Array.isArray(value) ? obj(value[0]) : obj(value);
  return str(author?.name).trim();
}

/** The `SocialMediaPosting` among a page's ld+json blocks (each a JSON text); undefined when none parses. */
function findPosting(blocks: readonly string[]): Json | undefined {
  for (const text of blocks) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      continue;
    }
    const nodes = Array.isArray(parsed) ? parsed : [parsed, ...arr(obj(parsed)?.['@graph'])];
    for (const raw of nodes) {
      const node = obj(raw);
      const type = node?.['@type'];
      if (node && (type === 'SocialMediaPosting' || (Array.isArray(type) && type.includes('SocialMediaPosting')))) return node;
    }
  }
  return undefined;
}

/**
 * The post in the rendered page's `SocialMediaPosting` ld+json, and the comments it lists (the first
 * 30); null when the page has no such block.
 */
export function dcardPostFromLd(blocks: readonly string[], id: string, link: string): { post: XPost; comments: XPost[] } | null {
  const posting = findPosting(blocks);
  if (!posting) return null;
  const title = str(posting.headline);
  const body = str(posting.articleBody) || str(posting.text);
  if (!title && !body) return null;
  const media = ldMedia(posting);
  const post: XPost = {
    id,
    author: '',
    name: authorName(posting.author),
    createdAt: time(posting.datePublished),
    text: withTitle(title, bodyText(body)),
    link,
    image: media[0]?.image ?? '',
    replyCount: interactionCount(posting, 'CommentAction') || num(posting.commentCount),
    likeCount: interactionCount(posting, 'LikeAction'),
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia: [],
  };
  const comments = arr(posting.comment).flatMap((raw, index): XPost[] => {
    const comment = obj(raw);
    const text = bodyText(str(comment?.text));
    if (!comment || !text) return [];
    return [reply(`${id}-ld-${index + 1}`, authorName(comment.author), time(comment.datePublished), text, link, 0, 0)];
  });
  return { post, comments };
}

/** What the page's head says when nothing else could be read: og title, description and pictures. */
export interface DcardPageMeta {
  title: string;
  description: string;
  images: string[];
}

/** Dcard's own suffix on a page title (` | Dcard`), and the forum name before it. */
function withoutSiteSuffix(title: string): string {
  return title
    .replace(/\s*[|｜\-–]\s*[^|｜\-–]*Dcard\s*$/i, '')
    .replace(/\s*[|｜\-–]\s*[^|｜\-–]{1,20}板\s*$/, '')
    .trim();
}

/**
 * The post as far as the page's head tells it (the title and a 150-character description): the
 * last resort, when neither the API nor the rendered page answered. Null when even the title is
 * missing.
 */
export function dcardPostFromMeta(meta: DcardPageMeta, id: string, link: string): XPost | null {
  const title = withoutSiteSuffix(meta.title);
  // Dcard's own name alone is a page that is not a post (its home, its "not found").
  if (!title || /^dcard$/i.test(title)) return null;
  const media = meta.images.map(dcardMediaUrl).filter(Boolean).slice(0, 3).map((url) => photo(url, 0, 0));
  return {
    id,
    author: '',
    name: '',
    createdAt: 0,
    text: withTitle(title, meta.description.trim()),
    link,
    image: media[0]?.image ?? '',
    replyCount: 0,
    likeCount: 0,
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia: [],
  };
}

function reply(id: string, name: string, createdAt: number, text: string, link: string, likes: number, replies: number): XPost {
  return {
    id, author: '', name, createdAt, text, link, image: '', replyCount: replies, likeCount: likes,
    inReplyTo: '', isRepost: false, media: [], quoteMedia: [],
  };
}

/**
 * One page of `/service/api/v3/posts/<id>/comments`: the comments with text, in the order asked
 * for. Each is named as Dcard shows it — its floor (`B5`, a reply `B5-1`) and who wrote it, the
 * poster marked `(OP)` — so the analysis can tell a reply from a comment and the poster from the
 * rest. `parent` is the comment `parentId` asked for, when this is its replies.
 */
export function dcardComments(body: unknown, postLink: string, parent?: DcardComment): DcardComment[] {
  return arr(obj(body)?.items).flatMap((raw): DcardComment[] => {
    const comment = obj(raw);
    if (!comment || comment.hidden === true || comment.hiddenByAuthor === true || comment.inReview === true) return [];
    // One line each, and a long one cut: up to 130 of them go into one analysis prompt.
    const text = compactPreview(str(comment.content), COMMENT_MAX_CHARS);
    const id = str(comment.id);
    if (!text || !id) return [];
    const floor = num(comment.floor);
    const author = obj(comment.author);
    const who = str(author?.displayName).trim() || str(comment.school).trim();
    const op = author?.isPostAuthor === true || comment.host === true ? ' (OP)' : '';
    const place = parent ? `B${parent.floor}-${floor}` : `B${floor}`;
    const link = !parent && floor > 0 ? `${postLink}/b/${floor}` : postLink;
    const post = reply(id, `${place} ${who}${op}`.trim(), time(comment.createdAt), text, link, num(comment.likeCount), num(comment.subCommentCount));
    return [{ post: parent ? { ...post, inReplyTo: parent.post.id } : post, floor }];
  });
}

/** A comment as read, and its floor (the `5` of `B5`): what asking for its replies takes. */
export interface DcardComment {
  post: XPost;
  floor: number;
}
