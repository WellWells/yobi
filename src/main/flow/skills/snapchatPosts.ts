import { load } from 'cheerio';
import { snapchatSpotlightUrl } from '../../../shared/linkSites/snapchatLinks';
import { parseIsoDuration } from '../../downloader/dashManifest';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';

/*
 * Parsing a Spotlight page. Its JSON-LD has the video (`VideoObject`), who posted it and the first
 * comments (`SocialMediaPosting`); the stream the page is built from (`self.__next_f`) has the
 * creator's own caption. JSON-LD's `headline` is that caption when there is one and Snapchat's own
 * words otherwise; its description of the footage is always Snapchat's. The same page carries other
 * people's videos ("up next"), so only what names this video's id is read.
 */

/** Snapchat's media hosts (`cf-st.sc-cdn.net`, `bolt-gcdn.sc-cdn.net`). */
export function isSnapchatMediaHost(host: string): boolean {
  return /(?:^|\.)sc-cdn\.net$/i.test(host);
}

/** An https URL on Snapchat's media hosts; "" for anything else. */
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

/** What the page's script stream says, its chunks joined: an object may start in one and end in the next. */
function flightText(html: string): string {
  return [...html.matchAll(/self\.__next_f\.push\((\[1,"[\s\S]*?"\])\)<\/script>/g)].map((match) => {
    try {
      return str((JSON.parse(match[1]) as unknown[])[1]);
    } catch {
      return '';
    }
  }).join('');
}

/** The JSON object that starts at `start`, braces inside its strings not counted; undefined when it is cut off. */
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

/** How the stream writes a value that is not there. */
const UNDEFINED = '$undefined';

/** A string of the stream: `$undefined` and a `$<hex>` reference to another row are not text, `$$` is a "$". */
function flightString(value: unknown): string {
  const text = str(value);
  if (!text.startsWith('$')) return text;
  return text.startsWith('$$') ? text.slice(1) : '';
}

export interface SnapchatPage {
  /** JSON-LD's `SocialMediaPosting` and `VideoObject` of this video. */
  posting?: Json;
  video?: Json;
  /** The stream's own record of this video: caption, counts, addresses. */
  flight?: Json;
  /** What the stream says the video shows, before JSON-LD fills in for a missing one; undefined when the stream was not read. */
  shows?: unknown;
  /** The page knows the id and has no video for it: the Spotlight does not exist (it still answers 200). */
  missing: boolean;
}

function handleOf(person: unknown): string {
  return str(obj(person)?.alternateName);
}

/** What a Spotlight page holds about the video `id`, and about no other. */
export function readSnapchatPage(html: string, id: string): SnapchatPage {
  const stream = flightText(html);
  // The page's own video comes first in the stream, its props from `videoId` on.
  const marker = `"videoId":${JSON.stringify(id)}`;
  const at = stream.indexOf(marker);
  const props = at >= 0 ? objectAt(`{${stream.slice(at)}`, 0) : undefined;
  const flight = obj(props?.video);
  const nodes = jsonLd(html);
  const video = nodes.find((node) => node['@type'] === 'VideoObject' && str(node.url).split(/[/?#]/).includes(id));
  // The posting names its author, not its id.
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

/** Epoch ms of an ISO date; 0 when it is not one. */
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
  /** Snapchat's words about the footage, marked as not the creator's. */
  description(text: string): string;
  transcript(text: string): string;
}

/** The same text but for its spaces and line breaks (a headline is one line). */
function sameWords(a: string, b: string): boolean {
  return a.replace(/\s+/g, ' ') === b.replace(/\s+/g, ' ');
}

/**
 * The creator's caption, then what Snapchat says the video shows. `transcript`: what is said in it
 * too, which only an analysis reads. A video Snapchat has no words for gets the same translated
 * stand-in as its JSON-LD headline and description ("Spotlight Snap"), which says nothing.
 */
function postText({ posting, video, flight, shows }: SnapchatPage, labels: SnapchatLabels, transcript: boolean): string {
  const headline = str(posting?.headline).trim();
  // A caption kept in another row of the stream is there, and the headline is then that caption.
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

/** The Spotlight as a post; null when the page holds neither its JSON-LD video nor its own record. */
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
