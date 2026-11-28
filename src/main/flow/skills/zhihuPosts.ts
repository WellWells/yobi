import type { ZhihuKind } from '../../../shared/linkSites/zhihuLinks';
import { zhihuUrl } from '../../../shared/linkSites/zhihuLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { PhotoCopy } from '../../../shared/xMedia';
import { audienceFromFlag, combineAudience, type PostAudience } from './postAudience';
import { httpsUrlOn, imageKey, isGifAddress, readZhihuHtml, sizedZhihuImage, unwrapZhihuLink, zhihuImageUrl, type ZhihuImage } from './zhihuHtml';
import type { XMedia, XPost, XVideoVariant } from './xPosts';

/*
 * A Zhihu item from the data its own page carries (`script#js-initialData`), which holds the whole
 * text for a visitor too. A pin's and a video's author is only a key into the page's users.
 */

/** What the page script hands back of the page's data: the item, and what it points at. */
export interface ZhihuPageData {
  entity: Json;
  /** The question an answer is under. */
  question?: Json;
  /** A question's answers on its page, in page order. */
  answers: Json[];
  /** The authors named by key, by that key. */
  users: Json;
  /** The pin a repin shares. */
  origin?: Json;
}

/** Where Zhihu's videos are streamed from, as plain mp4 files. */
export function isZhihuVideoHost(host: string): boolean {
  return /(?:^|\.)vzuu\.com$/i.test(host);
}

/** One answer's text under a question is cut here: a question carries a score of them. */
const ANSWER_MAX_CHARS = 4_000;
const VIDEO_QUALITIES = ['fhd', 'hd', 'sd', 'ld'] as const;

/** Zhihu's two sizes of a picture that an original is wide enough for. */
const COPY_WIDTHS = [720, 1_440] as const;
/** Marks an animated GIF as the widest copy that still fits a chat: LINE and an analysis get its still. */
const GIF_WIDTH = 2_560;
/** An original of unknown width: only a download on the computer asks for it. */
const UNKNOWN_WIDTH = 2_561;

/** A picture at Zhihu's sizes of it, its original the widest. One named without its hash has only its own address. */
export function zhihuPhoto({ url, width, height }: Pick<ZhihuImage, 'url' | 'width' | 'height'>): XMedia {
  const photo: XMedia = { kind: 'photo', image: url, width, height, durationMs: 0, variants: [] };
  const still = sizedZhihuImage(url, 'r', true);
  if (!still) return photo;
  const heightAt = (at: number): number => (width > 0 ? Math.round((height * at) / width) : 0);
  const copies: PhotoCopy[] = COPY_WIDTHS.filter((at) => width === 0 || at < width)
    .map((at) => ({ url: sizedZhihuImage(url, `${at}w`, true), width: at, height: heightAt(at) }));
  if (isGifAddress(url)) {
    copies.push({ url: still, width: Math.min(width || COPY_WIDTHS[1], GIF_WIDTH - 1), height });
    copies.push({ url: sizedZhihuImage(url, 'r'), width: GIF_WIDTH, height });
  } else if (copies.length > 0) {
    copies.push({ url: still, width: width || UNKNOWN_WIDTH, height });
  }
  return { ...photo, image: still, ...(copies.length > 0 ? { copies } : {}) };
}

function isLockedVideo(info: Json | undefined): boolean {
  return info?.isPaid === true || info?.isTrial === true;
}

/** A video's mp4 versions, highest first; none for one that has to be paid for or is a preview. */
function video(raw: unknown): XMedia | null {
  const info = obj(raw);
  if (!info || isLockedVideo(info)) return null;
  const playlist = obj(info.playlist);
  const versions = playlist ? VIDEO_QUALITIES.map((quality) => playlist[quality]) : arr(info.playlist);
  const variants = new Map<string, XVideoVariant>();
  for (const version of versions.map(obj)) {
    const url = httpsUrlOn(version?.playUrl, isZhihuVideoHost) || httpsUrlOn(version?.url, isZhihuVideoHost);
    // The two lowest qualities are the same file.
    const file = url.split('?')[0];
    if (!url || variants.has(file)) continue;
    const size = num(version?.size);
    variants.set(file, {
      url,
      bitrate: Math.round(num(version?.bitrate) * 1_000),
      width: num(version?.width),
      height: num(version?.height),
      ...(size > 0 ? { sizeBytes: size } : {}),
    });
  }
  if (variants.size === 0) return null;
  return {
    kind: 'video',
    image: zhihuImageUrl(info.thumbnail),
    width: num(info.width),
    height: num(info.height),
    durationMs: Math.round(num(info.duration) * 1_000),
    variants: [...variants.values()].sort((a, b) => b.bitrate - a.bitrate),
  };
}

interface Content {
  text: string;
  media: XMedia[];
}

/** A pin's parts: words, pictures, videos and links, in order. */
function pinContent(pin: Json): Content {
  const texts: string[] = [];
  const media: XMedia[] = [];
  const parts = arr(pin.content).map(obj).filter((part): part is Json => part !== undefined);
  for (const part of parts) {
    const type = str(part.type);
    if (type === 'text') {
      const { text, images } = readZhihuHtml(str(part.content));
      texts.push([str(part.title).trim(), text].filter(Boolean).join('\n\n'));
      media.push(...images.map(zhihuPhoto));
    } else if (type === 'image') {
      const url = zhihuImageUrl(part.originalUrl) || zhihuImageUrl(part.url);
      if (url) media.push(zhihuPhoto({ url, width: num(part.width), height: num(part.height) }));
    } else if (type === 'video') {
      // Only one of the two may carry the mark of a paid one: it stands for both.
      const locked = pin.isPaidVideo === true || isLockedVideo(part) || isLockedVideo(obj(part.videoInfo));
      const item = locked ? null : video(part.videoInfo) ?? video(part);
      if (item) media.push(item);
    } else if (str(part.url)) {
      texts.push([str(part.title).trim(), unwrapZhihuLink(str(part.url))].filter(Boolean).join('\n'));
    }
  }
  return { text: texts.filter(Boolean).join('\n\n'), media };
}

/** A column only its buyers read whole: what the page carries is a part of it. */
function isPartial(entity: Json): boolean {
  if (obj(entity.paidInfo)?.hasPurchased === true) return false;
  return str(entity.answerType) === 'paid' || str(entity.articleType) === 'paid' || obj(entity.paidInfo)?.hasPurchased === false;
}

function htmlContent(entity: Json, html: string): Content {
  const { text, images } = readZhihuHtml(html);
  const media = images.map(zhihuPhoto);
  const attachment = obj(entity.attachment);
  const attached = str(attachment?.type) === 'video' ? video(obj(attachment?.video)?.videoInfo) : null;
  return { text: isPartial(entity) ? `${text} …` : text, media: attached ? [attached, ...media] : media };
}

/** An article's cover goes first, unless the body shows the same picture. */
function withCover(article: Json, content: Content): Content {
  const url = zhihuImageUrl(article.titleImage);
  if (!url || content.media.some((item) => item.kind === 'photo' && imageKey(item.image) === imageKey(url))) return content;
  return { ...content, media: [zhihuPhoto({ url, width: 0, height: 0 }), ...content.media] };
}

function contentOf(kind: ZhihuKind, data: ZhihuPageData): Content {
  const { entity } = data;
  const titled = (title: unknown, content: Content): Content => ({ ...content, text: [str(title).trim(), content.text].filter(Boolean).join('\n\n') });
  switch (kind) {
    case 'answer':
      return titled(data.question?.title, htmlContent(entity, str(entity.content)));
    case 'article':
      return titled(entity.title, withCover(entity, htmlContent(entity, str(entity.content))));
    case 'question':
      return titled(entity.title, htmlContent(entity, str(entity.detail)));
    case 'zvideo': {
      const clip = video(entity.video);
      return titled(entity.title, { text: readZhihuHtml(str(entity.description)).text, media: clip ? [clip] : [] });
    }
    case 'pin':
      return pinContent(entity);
  }
}

function authorName(entity: Json, users: Json): string {
  const author = typeof entity.author === 'string' ? obj(users[entity.author]) : obj(entity.author);
  return str(author?.name);
}

function createdAt(entity: Json): number {
  return (num(entity.createdTime) || num(entity.created) || num(entity.publishedAt)) * 1_000;
}

/** Who a pin, and the pin it shares, are shown to: the one marker; the rest of Zhihu marks no audience. */
function audienceOf(kind: ZhihuKind, pins: readonly Json[]): PostAudience {
  if (kind !== 'pin') return 'unknown';
  return combineAudience(pins.map((pin) => {
    const permission = str(pin.viewPermission);
    return audienceFromFlag(permission ? permission === 'all' : undefined);
  }));
}

function cover(media: readonly XMedia[]): string {
  const first = media[0];
  return first ? (first.copies?.[0]?.url ?? first.image) : '';
}

/** The item itself. A repin quotes the pin it shares, whose media go in `quoteMedia`. */
export function zhihuPost(kind: ZhihuKind, id: string, data: ZhihuPageData): XPost {
  const { entity, users, origin } = data;
  const { text, media } = contentOf(kind, data);
  const shared = origin ? pinContent(origin) : null;
  const quote = origin && shared ? quoted(authorName(origin, users), shared.text) : '';
  const quoteMedia = shared?.media ?? [];
  return {
    id,
    author: '',
    name: authorName(entity, users),
    createdAt: createdAt(entity),
    text: [text, quote].filter(Boolean).join('\n\n'),
    link: zhihuUrl(kind, id, kind === 'answer' ? String(data.question?.id ?? '') : ''),
    image: cover(media) || cover(quoteMedia),
    replyCount: num(kind === 'question' ? entity.answerCount : entity.commentCount),
    likeCount: num(entity.voteupCount) || num(entity.reactionCount) || num(entity.likeCount),
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia,
    audience: audienceOf(kind, origin ? [entity, origin] : [entity]),
  };
}

function quoted(name: string, text: string): string {
  if (!text) return '';
  return `${name ? `${name}: ` : ''}${text}`.split('\n').map((line) => `> ${line}`).join('\n');
}

/** A question's answers as replies to it, in the order given; `short` cuts each to fit a prompt of many. */
export function zhihuAnswers(answers: readonly Json[], questionId: string, users: Json = {}, short = true): XPost[] {
  return answers.flatMap((answer): XPost[] => {
    const id = String(answer.id ?? '');
    if (!/^\d+$/.test(id)) return [];
    const { text, media } = htmlContent(answer, str(answer.content));
    if (!text && media.length === 0) return [];
    const chars = Array.from(text);
    return [{
      id,
      author: '',
      name: authorName(answer, users),
      createdAt: createdAt(answer),
      text: short && chars.length > ANSWER_MAX_CHARS ? `${chars.slice(0, ANSWER_MAX_CHARS).join('')}…` : text,
      link: zhihuUrl('answer', id, questionId),
      image: cover(media),
      replyCount: num(answer.commentCount),
      likeCount: num(answer.voteupCount),
      inReplyTo: '',
      isRepost: false,
      media,
      quoteMedia: [],
    }];
  });
}

/** An answer's id in that list: a number there may be past 2^53, so its own address comes first. */
function feedId(target: Json): string {
  const named = /\/answers\/(\d+)(?:[/?]|$)/.exec(str(target.url))?.[1];
  if (named) return named;
  if (typeof target.id === 'number') return Number.isSafeInteger(target.id) ? String(target.id) : '';
  return str(target.id);
}

/** An answer as `/api/v4/questions/<id>/feeds` lists it, under the names the page's own data uses. */
export function answerFromFeed(raw: unknown): Json | null {
  const target = obj(obj(raw)?.target);
  // The account's own answer kept to itself is not part of the question.
  if (!target || str(target.type) !== 'answer' || target.visible_only_to_author === true) return null;
  const paid = obj(target.paid_info);
  return {
    id: feedId(target),
    content: target.content,
    createdTime: target.created_time,
    voteupCount: target.voteup_count,
    commentCount: target.comment_count,
    answerType: target.answer_type,
    author: target.author,
    ...(paid ? { paidInfo: { hasPurchased: paid.has_purchased } } : {}),
  };
}
