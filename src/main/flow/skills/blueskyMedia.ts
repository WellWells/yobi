import type { PhotoCopy } from '../../../shared/xMedia';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia } from './xPosts';

const THUMB_SIDE = 1_000;
const FULL_WIDTH = { min: 1_081, max: 2_560 };

function addressOn(value: unknown, host: string): string {
  const raw = str(value).trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    return url.hostname === host ? url.toString() : '';
  } catch {
    return '';
  }
}

export function cdnPicture(value: unknown): string {
  const url = addressOn(value, 'cdn.bsky.app');
  return url && `${url.replace(/@[a-z]+$/, '')}@jpeg`;
}

function photo(thumbnail: unknown, fullsize: unknown, ratio: Json | undefined): XMedia | null {
  const image = cdnPicture(fullsize);
  if (!image) return null;
  const width = num(ratio?.width);
  const height = num(ratio?.height);
  const thumb = cdnPicture(thumbnail);
  const scale = THUMB_SIDE / Math.max(width, height, 1);
  const copies: PhotoCopy[] = [
    ...(thumb ? [{ url: thumb, width: Math.round(width * scale) || THUMB_SIDE, height: Math.round(height * scale) || THUMB_SIDE }] : []),
    { url: image, width: Math.min(FULL_WIDTH.max, Math.max(FULL_WIDTH.min, width)), height },
  ];
  return { kind: 'photo', image, width, height, durationMs: 0, variants: [], copies };
}

export interface BlueskyVideo {
  media: XMedia;
  did: string;
  cid: string;
  sizeBytes: number;
  mp4: boolean;
  playlist: string;
}

function video(view: Json, record: Json | undefined, did: string): BlueskyVideo | null {
  const file = obj(record?.video);
  const cid = str(view.cid) || str(obj(file?.ref)?.$link);
  const playlist = addressOn(view.playlist, 'video.bsky.app');
  if (!/^[a-z0-9]+$/i.test(cid) && !playlist) return null;
  const ratio = obj(view.aspectRatio) ?? obj(record?.aspectRatio);
  const looping = view.presentation === 'gif' || record?.presentation === 'gif';
  return {
    media: {
      kind: looping ? 'gif' : 'video',
      image: addressOn(view.thumbnail, 'video.bsky.app'),
      width: num(ratio?.width),
      height: num(ratio?.height),
      durationMs: 0,
      variants: [],
    },
    did,
    cid: /^[a-z0-9]+$/i.test(cid) ? cid : '',
    sizeBytes: num(file?.size),
    mp4: str(file?.mimeType) === 'video/mp4',
    playlist,
  };
}

export interface EmbedParts {
  media: XMedia[];
  video?: BlueskyVideo;
  card?: { title: string; uri: string; thumb: string };
  quote?: Json;
}

function pictures(items: unknown, thumbnail: string): EmbedParts {
  return {
    media: arr(items).flatMap((raw) => {
      const item = obj(raw);
      const found = item ? photo(item[thumbnail], item.fullsize, obj(item.aspectRatio)) : null;
      return found ? [found] : [];
    }),
  };
}

export function blueskyEmbed(view: Json | undefined, record: Json | undefined, did: string): EmbedParts {
  switch (view?.$type) {
    case 'app.bsky.embed.images#view':
      return pictures(view.images, 'thumb');
    case 'app.bsky.embed.gallery#view':
      return pictures(view.items, 'thumbnail');
    case 'app.bsky.embed.video#view': {
      const found = video(view, record, did);
      return found ? { media: [found.media], video: found } : { media: [] };
    }
    case 'app.bsky.embed.external#view': {
      const card = obj(view.external);
      const uri = str(card?.uri);
      return { media: [], ...(/^https?:\/\//i.test(uri) ? { card: { title: str(card?.title).trim(), uri, thumb: str(card?.thumb) } } : {}) };
    }
    case 'app.bsky.embed.record#view': {
      const quote = obj(view.record);
      return { media: [], ...(quote ? { quote } : {}) };
    }
    case 'app.bsky.embed.recordWithMedia#view': {
      const quote = obj(obj(view.record)?.record);
      return { ...blueskyEmbed(obj(view.media), obj(record?.media), did), ...(quote ? { quote } : {}) };
    }
    default:
      return { media: [] };
  }
}
