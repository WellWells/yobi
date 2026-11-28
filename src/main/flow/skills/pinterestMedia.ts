import type { PhotoCopy } from '../../../shared/xMedia';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia } from './xPosts';

/*
 * A pin's pictures and videos, read out of the pin as the page's own data address answers it. Only
 * the pin's cover names an original that can be fetched: the one a page of a newer pin names answers
 * 403, so those take the copies. Grid and recommended pins are never read.
 */

const PICTURE_HOST = /^i\.pinimg\.com$/i;
const VIDEO_HOST = /^v\d*\.pinimg\.com$/i;
/** The copies a picture is served at. */
const COPY_NAMES = ['736x', '564x', '474x', '236x'] as const;
/** The largest copy Pinterest makes: it answers for any picture, never wider than the original. */
const LARGE_COPY = 1_200;
const FULL_COPY = 736;
/**
 * The width an original is listed under when it is not a JPEG (LINE takes no GIF, a model's picture
 * neither, and a PNG runs past LINE's 1 MB): only the sizes for Telegram and the computer reach it,
 * the rest take a JPEG copy.
 */
const WIDE = 2_560;
/** Copies of a video in codecs Telegram on iOS does not play. */
const OTHER_CODEC_PATH = /\/(?:hevc|h265|av1|vp9)/i;
const V720 = 720;

/** A video as the pin tells it: the address of a file, or of the playlist one is found from. */
export interface PinVideo {
  media: XMedia;
  /** The HLS playlist, when the pin names no file. */
  playlist: string;
}

export interface PinMedia {
  media: XMedia[];
  /** Those of `media` still to be found a file (`pinterestVideo.ts`). */
  videos: PinVideo[];
}

function hostedUrl(value: unknown, host: RegExp): string {
  try {
    const url = new URL(str(value).trim());
    return url.protocol === 'https:' && host.test(url.hostname) && !url.username && !url.password && !url.port ? url.toString() : '';
  } catch {
    return '';
  }
}

interface Picture { url: string; width: number; height: number }

function picture(value: unknown): Picture | null {
  const image = obj(value);
  const url = hostedUrl(image?.url, PICTURE_HOST);
  return url ? { url, width: num(image?.width), height: num(image?.height) } : null;
}

/** The 1,200-pixel copy of a picture known at 736; null when the picture is no wider than that. */
function largeCopy(copy: Picture): Picture | null {
  if (copy.width < FULL_COPY || !copy.url.includes(`/${FULL_COPY}x/`)) return null;
  return {
    url: copy.url.replace(`/${FULL_COPY}x/`, `/${LARGE_COPY}x/`),
    width: LARGE_COPY,
    height: Math.round((copy.height * LARGE_COPY) / copy.width),
  };
}

/** A photo from its copies by name (`{"736x": {url, width, height}, …}`), with its original where that can be fetched. */
function photo(images: Json | undefined, original: Picture | null): XMedia | null {
  const named = COPY_NAMES.flatMap((name) => picture(images?.[name]) ?? []).filter((copy) => copy.width > 0);
  // A picture smaller than a copy's name is listed under its own width again.
  const copies: PhotoCopy[] = named.filter((copy, index) => named.findIndex((other) => other.width === copy.width) === index);
  const large = named[0] && !(original && original.width <= LARGE_COPY) ? largeCopy(named[0]) : null;
  if (large) copies.unshift(large);
  if (original) {
    const isJpeg = /\.jpe?g$/i.test(new URL(original.url).pathname) && original.width > 0;
    copies.unshift({ ...original, width: isJpeg ? original.width : Math.max(original.width, WIDE) });
  }
  const best = original ?? large ?? named[0];
  if (!best) return null;
  return {
    kind: 'photo',
    image: best.url,
    width: best.width,
    height: best.height,
    durationMs: 0,
    variants: [],
    ...(copies.length > 0 ? { copies } : {}),
  };
}

/** A video list (`{V_720P: {url, width, …}, V_HLSV4: {…}}`): its H.264 mp4, 720p first, else its playlist. */
function video(list: unknown, poster: string): PinVideo | null {
  const entries = Object.entries(obj(list) ?? {}).flatMap(([name, value]) => {
    const entry = obj(value);
    const url = hostedUrl(entry?.url, VIDEO_HOST);
    return entry && url ? [{ is720: name === 'V_720P', entry, url, path: new URL(url).pathname }] : [];
  });
  const mp4s = entries.filter(({ path }) => /\.mp4$/i.test(path) && !OTHER_CODEC_PATH.test(path));
  const file = mp4s.find(({ is720 }) => is720) ?? mp4s[0];
  const stream = entries.find(({ path }) => /\.m3u8$/i.test(path));
  const best = file ?? stream;
  if (!best) return null;
  const width = num(best.entry.width);
  const height = num(best.entry.height);
  // The pin gives the uploaded video's size; the file (a playlist's best too) is 720p.
  const scale = (!file || file.is720) && Math.min(width, height) > V720 ? V720 / Math.min(width, height) : 1;
  const size = { width: Math.round(width * scale), height: Math.round(height * scale) };
  return {
    media: {
      kind: 'video',
      image: hostedUrl(best.entry.thumbnail, PICTURE_HOST) || poster,
      ...size,
      durationMs: num(best.entry.duration),
      variants: file ? [{ url: file.url, bitrate: 0, ...size }] : [],
    },
    playlist: file ? '' : best.url,
  };
}

/** The pages of a newer ("idea") pin, each its blocks. */
export function storyPages(pin: Json): Json[][] {
  return arr(obj(pin.story_pin_data)?.pages).map((page) => arr(obj(page)?.blocks).flatMap((block) => {
    const found = obj(block);
    return found ? [found] : [];
  }));
}

/** What the pages show, in order; music, stickers and product tags are left out. */
function storyItems(pin: Json, poster: string): Array<XMedia | PinVideo> {
  return storyPages(pin).flat().flatMap((block) => {
    const type = str(block.type);
    const item = type === 'story_pin_video_block' ? video(obj(block.video)?.video_list, poster)
      : type === 'story_pin_image_block' ? photo(obj(obj(block.image)?.images), null)
        : null;
    return item ? [item] : [];
  });
}

function carousel(pin: Json): XMedia[] {
  return arr(obj(pin.carousel_data)?.carousel_slots).flatMap((slot) => photo(obj(obj(slot)?.images), null) ?? []);
}

/**
 * What a pin shows: a newer pin's pictures and videos in page order, a video, a carousel's pictures,
 * or the one picture (also a newer pin of one picture: its cover is that picture, with its original).
 */
export function pinMedia(pin: Json): PinMedia {
  const images = obj(pin.images);
  const cover = photo(images, picture(images?.orig));
  // A JPEG copy: the cover's original can be a PNG of some megabytes.
  const poster = picture(images?.['736x'])?.url ?? '';
  const story = storyItems(pin, poster);
  const clip = video(obj(pin.videos)?.video_list, poster);
  const items = story.length > 1 || story.some((item) => 'playlist' in item) ? story : clip ? [clip] : [];
  if (items.length > 0) {
    return {
      media: items.map((item) => ('playlist' in item ? item.media : item)),
      videos: items.filter((item): item is PinVideo => 'playlist' in item && item.playlist !== ''),
    };
  }
  const slides = carousel(pin);
  if (slides.length > 1) return { media: slides, videos: [] };
  const single = cover ?? story.find((item): item is XMedia => 'kind' in item);
  return { media: single ? [single] : [], videos: [] };
}
