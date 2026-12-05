import { load } from 'cheerio';
import { okRuVideoUrl } from '../../../shared/linkSites/okRuLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost, XVideoVariant } from './xPosts';

function urlOn(value: unknown, hosts: RegExp): string {
  const raw = str(value).trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    return hosts.test(url.hostname) ? url.toString() : '';
  } catch {
    return '';
  }
}

export function okRuPictureUrl(value: unknown): string {
  return urlOn(value, /(?:^|\.)okcdn\.ru$/i);
}

function videoUrl(value: unknown): string {
  return urlOn(value, /(?:^|\.)(?:okcdn\.ru|vkuser\.net)$/i);
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const SHORT_SIDE: Readonly<Record<string, number>> = {
  mobile: 144,
  lowest: 240,
  low: 360,
  sd: 480,
  hd: 720,
  full: 1_080,
  quad: 1_440,
  ultra: 2_160,
};

function versionSize(name: string, width: number, height: number): { width: number; height: number } {
  const nominal = SHORT_SIDE[name] ?? 0;
  const short = Math.min(width, height);
  if (nominal === 0 || short <= 0) return { width: 0, height: nominal };
  const scale = Math.min(nominal, short) / short;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

function variantsOf(metadata: Json, width: number, height: number, userAgent: string): XVideoVariant[] {
  return arr(metadata.videos)
    .flatMap((raw) => {
      const version = obj(raw);
      const url = videoUrl(version?.url);
      if (!version || !url || version.disallowed === true) return [];
      return [{ url, bitrate: 0, ...versionSize(str(version.name), width, height), headers: { 'User-Agent': userAgent } }];
    })
    .sort((a, b) => b.height - a.height);
}

function playerMetadata(html: string, videoId: string): Json | undefined {
  const $ = load(html);
  for (const el of $('[data-module="OKVideo"][data-options]').toArray()) {
    const flashvars = obj(obj(parseJson($(el).attr('data-options') ?? ''))?.flashvars);
    const raw = flashvars?.metadata;
    const metadata = obj(typeof raw === 'string' ? parseJson(raw) : raw);
    const movie = obj(metadata?.movie);
    if (metadata && movie && [str(movie.id), str(movie.movieId), $(el).attr('data-movie-id')].includes(videoId)) return metadata;
  }
  return undefined;
}

export interface OkRuVideo {
  title: string;
  media: XMedia | null;
  poster: string;
  likes: number;
  owner: string;
}

const MISSING_STUBS = '.unavailable-video-stub, .vp_video_stub.__na';

export function readOkRuVideo(html: string, videoId: string, userAgent: string): OkRuVideo | 'missing' | null {
  const metadata = playerMetadata(html, videoId);
  if (!metadata) return load(html)(MISSING_STUBS).length > 0 ? 'missing' : null;
  const movie = obj(metadata.movie) ?? {};
  const width = num(movie.width);
  const height = num(movie.height);
  const poster = okRuPictureUrl(movie.poster);
  const variants = str(movie.status) === 'OK' ? variantsOf(metadata, width, height, userAgent) : [];
  const seconds = Number(movie.duration);
  return {
    title: str(movie.title).trim(),
    poster,
    likes: num(metadata.likeCount),
    owner: str(metadata.compilationTitle).trim(),
    media: variants.length > 0
      ? {
        kind: 'video',
        image: poster,
        width,
        height,
        durationMs: Number.isFinite(seconds) ? Math.round(seconds * 1_000) : 0,
        variants,
      }
      : null,
  };
}

function pageDetails(html: string): { description: string; createdAt: number; comments: number } {
  const $ = load(html);
  const content = (name: string): string => $(`meta[itemprop="${name}"]`).first().attr('content') ?? '';
  const at = Date.parse(content('uploadDate'));
  const counts = $('meta[itemprop="interactionCount"]').toArray().map((el) => /^UserComments:(\d+)$/.exec($(el).attr('content') ?? '')?.[1]);
  return {
    description: content('description').trim(),
    createdAt: Number.isFinite(at) ? at : 0,
    comments: Number(counts.find((count) => count !== undefined) ?? 0),
  };
}

export function okRuVideoPost(html: string, videoId: string, video: OkRuVideo, page: boolean): XPost {
  const { description, createdAt, comments } = page ? pageDetails(html) : { description: '', createdAt: 0, comments: 0 };
  const text = description && description !== video.title ? [video.title, description].filter(Boolean).join('\n\n') : video.title;
  return {
    id: `video-${videoId}`,
    author: '',
    name: video.owner,
    createdAt,
    text,
    link: okRuVideoUrl(videoId),
    image: video.poster,
    replyCount: comments,
    likeCount: video.likes,
    inReplyTo: '',
    isRepost: false,
    media: video.media ? [video.media] : [],
    quoteMedia: [],
  };
}
