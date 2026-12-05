import { load } from 'cheerio';
import { snapchatSpotlightUrl } from '../../../shared/linkSites/snapchatLinks';
import { parseIsoDuration } from '../../downloader/dashManifest';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';

export function isSnapchatMediaHost(host: string): boolean {
  return /(?:^|\.)sc-cdn\.net$/i.test(host);
}

function mediaUrl(value: unknown): string {
  try {
    const url = new URL(str(value).trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    return isSnapchatMediaHost(url.hostname) ? url.toString() : '';
  } catch {
    return '';
  }
}

function jsonLd(html: string): Json[] {
  const $ = load(html);
  return $('script[type="application/ld+json"]').toArray().flatMap((script): Json[] => {
    try {
      const parsed: unknown = JSON.parse($(script).text());
      return (Array.isArray(parsed) ? parsed : [parsed]).flatMap((node): Json[] => {
        const found = obj(node);
        return found ? [found] : [];
      });
    } catch {
      return [];
    }
  });
}

function flightText(html: string): string {
  return [...html.matchAll(/self\.__next_f\.push\((\[1,"[\s\S]*?"\])\)<\/script>/g)].map((match) => {
    try {
      return str((JSON.parse(match[1]) as unknown[])[1]);
    } catch {
      return '';
    }
  }).join('');
}

function objectAt(text: string, start: number): Json | undefined {
  let depth = 0;
  let quoted = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '\\') i++;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) {
      try {
        return obj(JSON.parse(text.slice(start, i + 1)));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

const UNDEFINED = '$undefined';

function flightString(value: unknown): string {
  const text = str(value);
  if (!text.startsWith('$')) return text;
  return text.startsWith('$$') ? text.slice(1) : '';
}

export interface SnapchatPage {
  posting?: Json;
  video?: Json;
  flight?: Json;
  shows?: unknown;
  missing: boolean;
}

function handleOf(person: unknown): string {
  return str(obj(person)?.alternateName);
}

export function readSnapchatPage(html: string, id: string): SnapchatPage {
  const stream = flightText(html);
  const marker = `"videoId":${JSON.stringify(id)}`;
  const at = stream.indexOf(marker);
  const props = at >= 0 ? objectAt(`{${stream.slice(at)}`, 0) : undefined;
  const flight = obj(props?.video);
  const nodes = jsonLd(html);
  const video = nodes.find((node) => node['@type'] === 'VideoObject' && str(node.url).split(/[/?#]/).includes(id));
  const account = handleOf(video?.creator) || flightString(flight?.postingUsername);
  const posting = account
    ? nodes.find((node) => node['@type'] === 'SocialMediaPosting' && handleOf(node.author) === account)
    : undefined;
  const noVideo = props !== undefined && (props.video === undefined || props.video === UNDEFINED);
  return { posting, video, flight, shows: props?.description, missing: !video && noVideo };
}

function counted(video: Json | undefined, action: string): number {
  const entry = arr(video?.interactionStatistic).map(obj).find((stat) => obj(stat?.interactionType)?.['@type'] === action);
  return num(entry?.userInteractionCount);
}

function time(value: unknown): number {
  const at = Date.parse(str(value));
  return Number.isFinite(at) ? at : 0;
}

function pageMedia({ video, flight }: SnapchatPage): XMedia[] {
  const url = mediaUrl(video?.contentUrl) || mediaUrl(flightString(flight?.videoUrl));
  if (!url) return [];
  const width = num(video?.width);
  const height = num(video?.height);
  return [{
    kind: 'video',
    image: mediaUrl(video?.thumbnailUrl) || mediaUrl(flightString(flight?.posterUrl)),
    width,
    height,
    durationMs: Math.round(parseIsoDuration(str(video?.duration)) * 1_000),
    variants: [{ url, bitrate: 0, width, height }],
  }];
}

export interface SnapchatLabels {
  description(text: string): string;
  transcript(text: string): string;
}

function sameWords(a: string, b: string): boolean {
  return a.replace(/\s+/g, ' ') === b.replace(/\s+/g, ' ');
}

function postText({ posting, video, flight, shows }: SnapchatPage, labels: SnapchatLabels, transcript: boolean): string {
  const headline = str(posting?.headline).trim();
  const elsewhere = /^\$[0-9a-f]+$/.test(str(flight?.caption));
  const caption = flightString(flight?.caption).trim() || (elsewhere ? headline : '');
  const described = (str(posting?.text) || str(video?.description) || flightString(shows)).trim();
  const none = shows === UNDEFINED || sameWords(described, headline);
  const words = [sameWords(headline, caption) || sameWords(headline, described) ? '' : headline, none ? '' : described].filter(Boolean);
  const said = transcript ? str(video?.transcript).trim() : '';
  return [
    caption,
    words.length > 0 ? labels.description(words.join('\n\n')) : '',
    said ? labels.transcript(said) : '',
  ].filter(Boolean).join('\n\n');
}

export function snapchatPost(page: SnapchatPage, id: string, labels: SnapchatLabels, options: { transcript: boolean }): XPost | null {
  const { posting, video, flight } = page;
  if (!video && !flight) return null;
  const person = obj(posting?.author) ?? obj(video?.creator);
  const author = handleOf(person) || flightString(flight?.postingUsername);
  const media = pageMedia(page);
  return {
    id,
    author,
    name: str(person?.name) || flightString(flight?.creatorName) || author,
    createdAt: time(posting?.datePublished) || time(video?.uploadDate) || Number(flightString(flight?.uploadTimestampMs)) || 0,
    text: postText(page, labels, options.transcript),
    link: snapchatSpotlightUrl(id, author),
    image: media[0]?.image || mediaUrl(arr(posting?.image)[0]),
    replyCount: num(flight?.commentCount) || counted(video, 'CommentAction') || num(posting?.commentCount),
    likeCount: num(flight?.likeCount) || counted(video, 'LikeAction'),
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia: [],
  };
}
