import { isPinterestHost, pinterestPinUrl } from '../../../shared/linkSites/pinterestLinks';
import { photoUrl } from '../../../shared/xMedia';
import { arr, num, obj, str, type Json } from './jsonPick';
import { pinMedia, storyPages, type PinVideo } from './pinterestMedia';
import type { XPost } from './xPosts';

/* Parsing a pin and its comments as Pinterest's own data addresses answer them. */

function response(answer: unknown): Json | undefined {
  const found = obj(obj(answer)?.resource_response);
  return str(found?.status) === 'success' ? found : undefined;
}

/** The pin of an answer; undefined when it is not one. */
export function pinOf(answer: unknown): Json | undefined {
  const pin = obj(response(answer)?.data);
  return str(pin?.type) === 'pin' ? pin : undefined;
}

/**
 * A text as it is shown: plain text, so nothing is decoded. Pasted recipes carry runs of U+FFFC, the
 * mark of a picture left behind, and lines of spaces.
 */
function tidy(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/￼/g, '').replace(/[^\S\n]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

/** The first of `keys` that holds words. */
function words(from: Json | undefined, ...keys: string[]): string {
  return keys.map((key) => tidy(str(from?.[key]))).find(Boolean) ?? '';
}

/** Who made the pin, before who saved it. */
function author(pin: Json): { username: string; name: string } {
  for (const key of ['closeup_unified_attribution', 'closeup_attribution', 'native_creator', 'origin_pinner', 'pinner']) {
    const person = obj(pin[key]);
    const username = words(person, 'username');
    const name = words(person, 'full_name');
    if (username || name) return { username, name: name || username };
  }
  return { username: '', name: '' };
}

/** The page a pin leads to; "" for none, or another page of Pinterest's. */
function outboundLink(pin: Json): string {
  const link = words(pin, 'link');
  try {
    const url = new URL(link);
    return /^https?:$/.test(url.protocol) && !isPinterestHost(url.hostname) ? link : '';
  } catch {
    return '';
  }
}

/** The YouTube video a pin plays in place of its picture, when the pin does not lead there itself; else "". */
function embeddedVideo(pin: Json): string {
  const id = /^https?:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})(?:[?/#]|$)/.exec(words(obj(pin.embed), 'src'))?.[1];
  return id && !outboundLink(pin).includes(id) ? `https://www.youtube.com/watch?v=${id}` : '';
}

/**
 * The title, the description, the words a newer pin writes on its pages, the YouTube video it plays
 * and where it leads; each once.
 */
function pinText(pin: Json): string {
  const parts = [
    words(pin, 'title'),
    // The one the pin was saved with, before the linked page's.
    words(pin, 'description', 'closeup_unified_description'),
    ...storyPages(pin).flat().map((block) => words(block, 'text')),
    embeddedVideo(pin),
    outboundLink(pin),
  ];
  return parts.filter((part, index) => part && parts.indexOf(part) === index).join('\n\n');
}

/** Each kind of reaction counted under its number. */
function reactions(from: Json): number {
  return Object.values(obj(from.reaction_counts) ?? {}).reduce<number>((sum, count) => sum + num(count), 0);
}

function time(value: unknown): number {
  const at = Date.parse(str(value));
  return Number.isFinite(at) ? at : 0;
}

export interface PinRead {
  post: XPost;
  /** The post's videos still to be found a file. */
  videos: PinVideo[];
  /** What the comments are asked for by, which is not the pin's id; "" when the pin does not tell. */
  commentsId: string;
}

/** The pin; null when it holds no words and no media. */
export function pinPost(pin: Json, id: string): PinRead | null {
  const { media, videos } = pinMedia(pin);
  const text = pinText(pin);
  if (!text && media.length === 0) return null;
  const { username, name } = author(pin);
  const comments = obj(pin.aggregated_pin_data);
  const commentsId = str(comments?.id);
  const [first] = media;
  return {
    post: {
      id,
      author: username,
      name,
      createdAt: time(pin.created_at),
      text,
      link: pinterestPinUrl(id),
      // The still of a GIF, whose own file moves.
      image: first ? (first.kind === 'photo' ? photoUrl(first, 'medium') : first.image) : '',
      replyCount: num(comments?.comment_count),
      likeCount: reactions(pin),
      inReplyTo: '',
      isRepost: false,
      media,
      quoteMedia: [],
    },
    videos,
    commentsId: /^\d+$/.test(commentsId) ? commentsId : '',
  };
}

/** A comment, or a person's "tried it" note, whose replies are asked for at another address. */
export interface PinComment {
  post: XPost;
  isNote: boolean;
}

/**
 * The comments of an answer, those without words (a picture alone) left out; null when it is not an
 * answer. `parent` is the comment they reply to: the analysis reads who and what, so each reply's
 * name says whom it answers.
 */
export function pinComments(answer: unknown, link: string, parent?: XPost): PinComment[] | null {
  const items = response(answer)?.data;
  if (!Array.isArray(items)) return null;
  return arr(items).flatMap((raw) => {
    const item = obj(raw);
    const isNote = str(item?.type) === 'userdiditdata';
    const text = words(item, isNote ? 'details' : 'text');
    const id = str(item?.id);
    if (!item || !text || !id) return [];
    const user = obj(item.user);
    const username = words(user, 'username');
    const name = words(user, 'full_name') || username;
    const answering = parent && (parent.author ? `@${parent.author}` : parent.name);
    return [{
      post: {
        id,
        author: username,
        name: [name, answering ? `reply to ${answering}` : ''].filter(Boolean).join(' · '),
        createdAt: time(item.created_at) || time(item.done_at),
        text,
        link,
        image: '',
        replyCount: num(item.comment_count),
        likeCount: reactions(item) || num(item.like_count),
        inReplyTo: parent?.id ?? '',
        isRepost: false,
        media: [],
        quoteMedia: [],
      },
      isNote,
    }];
  });
}
