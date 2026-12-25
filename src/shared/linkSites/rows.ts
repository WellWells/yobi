import { parseAppStoreUrl } from './appStoreLinks';
import { parsePlayUrl } from './playLinks';
import { parseFacebookUrl } from '../facebookLinks';
import { BILIBILI_SHARE_TITLE, bilibiliListVideoId, bilibiliVideoUrl, parseBilibiliListUrl, parseBilibiliUrl } from './bilibiliLinks';
import { COMMUNITY_ROWS } from './communityRows';
import { parseDcardUrl } from './dcardLinks';
import { parseKakaoStickerUrl } from './kakaoStickerLinks';
import { parseLineStickerUrl } from './lineStickerLinks';
import { INSTAGRAM_HOST_HINT, parseInstagramUrl } from '../instagramLinks';
import { parseM3u8Url } from './m3u8Links';
import { netflixSearchPhrase, parseNetflixSearchUrl, parseNetflixUrl } from './netflixLinks';
import { THREADS_HOST_HINT, parseThreadsPostUrl } from '../threadsLinks';
import { parsePttUrl } from './pttLinks';
import { parseRedditUrl } from './redditLinks';
import { parseSoundcloudUrl } from './soundcloudLinks';
import { parseTikTokUrl } from './tiktokLinks';
import { parseTruthSocialUrl } from './truthSocialLinks';
import { parseVimeoListUrl, parseVimeoUrl } from './vimeoLinks';
import { parseWeiboUrl } from './weiboLinks';
import { X_POST_HOST_HINT, parseXPostUrl } from '../xHandles';
import {
  isYoutubeMusicUrl, strictYoutubeListId, strictYoutubePlaylistId, strictYoutubeVideoId, youtubePlaylistUrl, youtubeWatchUrl,
} from '../youtubeUrl';
import { parseYoutubeSearchUrl, youtubeSearchPhrase } from './youtubeSearchLinks';
import { PLAYLIST_KIND, SEARCH_KIND } from './types';
import type {
  LinkMatch, LinkRef, LinkSiteRow, PostRef, PostRow, PostSiteId, StickerRef, StickerRow, VideoRef, VideoRow, VideoSiteId,
} from './types';

function postRef(site: PostSiteId, ref: { url: string; id: string; author: string; kind?: string }): PostRef {
  return { site, shape: 'post', url: ref.url, id: ref.id, author: ref.author, ...(ref.kind ? { kind: ref.kind } : {}) };
}

export function youtubeVideoRef(id: string): VideoRef {
  return { site: 'youtube', shape: 'video', url: youtubeWatchUrl(id), id, author: '' };
}

function playlistRef(site: VideoSiteId, list: { id: string; url: string }): VideoRef {
  return { site, shape: 'video', url: list.url, id: list.id, author: '', kind: PLAYLIST_KIND };
}

const LIST_KINDS: ReadonlySet<string> = new Set([PLAYLIST_KIND, 'set']);

export function isListLink(ref: LinkRef): boolean {
  return ref.shape === 'video' && LIST_KINDS.has(ref.kind ?? '');
}

export function isSearchLink(ref: LinkRef | undefined): boolean {
  return ref?.shape === 'video' && ref.kind === SEARCH_KIND;
}

export function searchQueryOf(ref: LinkRef): string {
  return isSearchLink(ref) ? ref.id.slice(SEARCH_ID_PREFIX.length) : '';
}

const SEARCH_ID_PREFIX = 'search:';

function searchRef(site: VideoSiteId, search: { query: string; url: string } | null): VideoRef | null {
  return search ? { site, shape: 'video', url: search.url, id: `${SEARCH_ID_PREFIX}${search.query}`, author: '', kind: SEARCH_KIND } : null;
}

const X_ROW: PostRow = {
  id: 'x',
  label: 'X',
  shape: 'post',
  match(token) {
    if (!X_POST_HOST_HINT.test(token)) return null;
    const ref = parseXPostUrl(token);
    return ref ? postRef('x', { url: `https://x.com/${ref.author || 'i'}/status/${ref.id}`, id: ref.id, author: ref.author }) : null;
  },
};

const THREADS_ROW: PostRow = {
  id: 'threads',
  label: 'Threads',
  shape: 'post',
  match(token) {
    if (!THREADS_HOST_HINT.test(token)) return null;
    const ref = parseThreadsPostUrl(token);
    return ref ? postRef('threads', ref) : null;
  },
};

const INSTAGRAM_ROW: PostRow = {
  id: 'instagram',
  label: 'Instagram',
  shape: 'post',
  match(token) {
    if (!INSTAGRAM_HOST_HINT.test(token)) return null;
    const ref = parseInstagramUrl(token);
    return ref ? postRef('instagram', ref) : null;
  },
  mediaOnly: (ref) => ref.kind !== 'post' && ref.kind !== 'share' && ref.kind !== 'profile',
  account: (ref) => ref.kind === 'profile',
};

const FACEBOOK_ROW: PostRow = {
  id: 'facebook',
  label: 'Facebook',
  shape: 'post',
  match(token) {
    if (!/(?:^|[./])(?:facebook\.com|fb\.com|fb\.watch)\//i.test(token)) return null;
    const ref = parseFacebookUrl(token);
    return ref ? postRef('facebook', ref) : null;
  },
  mediaOnly: (ref) => ref.kind === 'story',
};

const TIKTOK_ROW: PostRow = {
  id: 'tiktok',
  label: 'TikTok',
  shape: 'post',
  match(token) {
    if (!/(?:^|[./])tiktok\.com\//i.test(token)) return null;
    const ref = parseTikTokUrl(token);
    return ref ? postRef('tiktok', ref) : null;
  },
};

const PTT_ROW: PostRow = {
  id: 'ptt',
  label: 'PTT',
  shape: 'post',
  match(token) {
    if (!/(?:^|[./])(?:ptt\.cc|pttweb\.cc|moptt\.tw|bbs\.beptt\.tw)\//i.test(token)) return null;
    const ref = parsePttUrl(token);
    return ref ? postRef('ptt', ref) : null;
  },
  pushes: true,
  region: 'tw',
};

const DCARD_ROW: PostRow = {
  id: 'dcard',
  label: 'Dcard',
  shape: 'post',
  analysisReplies: 130,
  match(token) {
    if (!/(?:^|[./])dcard\.tw\//i.test(token)) return null;
    const ref = parseDcardUrl(token);
    return ref ? postRef('dcard', ref) : null;
  },
  region: 'tw',
};

const REDDIT_ROW: PostRow = {
  id: 'reddit',
  label: 'Reddit',
  shape: 'post',
  analysisReplies: 25,
  match(token) {
    if (!/(?:^|[./])(?:reddit\.com|redd\.it)\//i.test(token)) return null;
    const ref = parseRedditUrl(token);
    return ref ? postRef('reddit', ref) : null;
  },
};

const WEIBO_ROW: PostRow = {
  id: 'weibo',
  label: 'Weibo',
  shape: 'post',
  match(token) {
    if (!/(?:^|[./])weibo\.(?:com|cn)\//i.test(token)) return null;
    const ref = parseWeiboUrl(token);
    return ref ? postRef('weibo', ref) : null;
  },
};

const TRUTH_SOCIAL_ROW: PostRow = {
  id: 'truthsocial',
  label: 'Truth Social',
  shape: 'post',
  match(token) {
    if (!/(?:^|[./])truthsocial\.com\//i.test(token)) return null;
    const ref = parseTruthSocialUrl(token);
    return ref ? postRef('truthsocial', ref) : null;
  },
};

const APP_STORE_ROW: PostRow = {
  id: 'appstore',
  label: 'App Store',
  shape: 'post',
  match(token) {
    if (!/(?:^|\/\/)apps\.apple\.com\//i.test(token)) return null;
    const ref = parseAppStoreUrl(token);
    return ref ? postRef('appstore', { url: ref.url, id: ref.id, author: '' }) : null;
  },
};

const GOOGLE_PLAY_ROW: PostRow = {
  id: 'googleplay',
  label: 'Google Play',
  shape: 'post',
  match(token) {
    if (!/(?:^|\/\/)play\.google\.com\/store\/apps\/details/i.test(token)) return null;
    const ref = parsePlayUrl(token);
    return ref ? postRef('googleplay', { url: ref.url, id: ref.id, author: '' }) : null;
  },
};

const YOUTUBE_ROW: VideoRow = {
  id: 'youtube',
  label: 'YouTube',
  shape: 'video',
  summary: true,
  subtitles: true,
  match(token) {
    const id = strictYoutubeVideoId(token);
    if (!id) {
      const list = strictYoutubePlaylistId(token);
      return list ? playlistRef('youtube', { id: list, url: youtubePlaylistUrl(list) }) : searchRef('youtube', parseYoutubeSearchUrl(token));
    }
    const ref: VideoRef = isYoutubeMusicUrl(token) ? { ...youtubeVideoRef(id), kind: 'music' } : youtubeVideoRef(id);
    return strictYoutubeListId(token) ? { ...ref, inList: true } : ref;
  },
  searchPhrase: youtubeSearchPhrase,
};

export function bilibiliVideoRef(token: string): VideoRef | null {
  const link = parseBilibiliUrl(token);
  if (!link) {
    const playing = bilibiliListVideoId(token);
    return playing ? { site: 'bilibili', shape: 'video', url: bilibiliVideoUrl(playing), id: playing, author: '', inList: true } : null;
  }
  if (link.kind === 'short') return { site: 'bilibili', shape: 'video', url: link.url, id: link.id, author: '', kind: 'short' };
  const variant = link.part > 1 ? { variant: `p=${link.part}` } : {};
  return { site: 'bilibili', shape: 'video', url: link.url, id: link.id, author: '', ...variant };
}

function bilibiliRowRef(token: string): VideoRef | null {
  const video = bilibiliVideoRef(token);
  if (video) return video;
  const list = parseBilibiliListUrl(token);
  return list ? playlistRef('bilibili', list) : null;
}

const BILIBILI_ROW: VideoRow = {
  id: 'bilibili',
  label: 'bilibili',
  shape: 'video',
  summary: true,
  subtitles: true,
  match: bilibiliRowRef,
  shareTitle: BILIBILI_SHARE_TITLE,
};

export function soundcloudRef(token: string): VideoRef | null {
  const link = parseSoundcloudUrl(token);
  return link ? { site: 'soundcloud', shape: 'video', url: link.url, id: link.id, author: link.artist, kind: link.kind } : null;
}

const SOUNDCLOUD_ROW: VideoRow = {
  id: 'soundcloud',
  label: 'SoundCloud',
  shape: 'video',
  summary: false,
  subtitles: false,
  audioOnly: true,
  match: soundcloudRef,
};

export function vimeoVideoRef(token: string): VideoRef | null {
  const link = parseVimeoUrl(token);
  if (link) return { site: 'vimeo', shape: 'video', url: link.url, id: link.id, author: '' };
  const list = parseVimeoListUrl(token);
  return list ? playlistRef('vimeo', list) : null;
}

const VIMEO_ROW: VideoRow = {
  id: 'vimeo',
  label: 'Vimeo',
  shape: 'video',
  summary: false,
  subtitles: true,
  match: vimeoVideoRef,
};

export function netflixVideoRef(token: string): VideoRef | null {
  const link = parseNetflixUrl(token);
  return link ? { site: 'netflix', shape: 'video', url: link.url, id: link.id, author: '' } : null;
}

function netflixRowRef(token: string): VideoRef | null {
  return netflixVideoRef(token) ?? searchRef('netflix', parseNetflixSearchUrl(token));
}

const NETFLIX_ROW: VideoRow = {
  id: 'netflix',
  label: 'Netflix',
  shape: 'video',
  summary: true,
  story: true,
  subtitles: true,
  wordsOnly: true,
  episodes: true,
  opens: true,
  match: netflixRowRef,
  searchPhrase: netflixSearchPhrase,
};

export function m3u8VideoRef(token: string): VideoRef | null {
  const link = parseM3u8Url(token);
  return link ? { site: 'm3u8', shape: 'video', url: link.url, id: link.id, author: '' } : null;
}

const M3U8_ROW: VideoRow = {
  id: 'm3u8',
  label: 'm3u8',
  shape: 'video',
  summary: false,
  subtitles: false,
  match: m3u8VideoRef,
};

export function lineStickerRef(token: string): StickerRef | null {
  const link = parseLineStickerUrl(token);
  return link ? { site: 'linesticker', shape: 'sticker', kind: link.kind, url: link.url, id: link.id, author: '' } : null;
}

const LINE_STICKER_ROW: StickerRow = {
  id: 'linesticker',
  label: 'LINE STORE',
  shape: 'sticker',
  match: lineStickerRef,
};

export function kakaoStickerRef(token: string): StickerRef | null {
  const link = parseKakaoStickerUrl(token);
  return link ? { site: 'kakaoemoticon', shape: 'sticker', kind: link.kind, url: link.url, id: link.id, author: '' } : null;
}

const KAKAO_STICKER_ROW: StickerRow = {
  id: 'kakaoemoticon',
  label: 'Kakao',
  shape: 'sticker',
  match: kakaoStickerRef,
};

export const LINK_SITE_ROWS: readonly LinkSiteRow[] = [
  X_ROW, THREADS_ROW, INSTAGRAM_ROW, FACEBOOK_ROW, TIKTOK_ROW, PTT_ROW, DCARD_ROW, REDDIT_ROW, WEIBO_ROW, TRUTH_SOCIAL_ROW, ...COMMUNITY_ROWS, APP_STORE_ROW, GOOGLE_PLAY_ROW, LINE_STICKER_ROW, KAKAO_STICKER_ROW, YOUTUBE_ROW, BILIBILI_ROW, SOUNDCLOUD_ROW, VIMEO_ROW, NETFLIX_ROW, M3U8_ROW,
];

const POST_ROWS = LINK_SITE_ROWS.filter((row): row is PostRow => row.shape === 'post');
const VIDEO_ROWS = LINK_SITE_ROWS.filter((row): row is VideoRow => row.shape === 'video');
const STICKER_ROWS = LINK_SITE_ROWS.filter((row): row is StickerRow => row.shape === 'sticker');

function scan<R extends LinkRef>(text: string, take: (token: string) => R | null): LinkMatch<R> | null {
  const tokens = text.split(/\s+/).filter(Boolean);
  for (const [index, token] of tokens.entries()) {
    const ref = take(token);
    if (!ref) continue;
    const prompt = [...tokens.slice(0, index), ...tokens.slice(index + 1)].join(' ').trim();
    return { ref, prompt };
  }
  return null;
}

function firstMatch<R>(rows: ReadonlyArray<{ match(token: string): R | null }>, token: string): R | null {
  for (const row of rows) {
    const ref = row.match(token);
    if (ref) return ref;
  }
  return null;
}

export function matchPostLink(text: string): LinkMatch<PostRef> | null {
  return scan(text, (token) => firstMatch(POST_ROWS, token.replace(/^<|>$/g, '')));
}

export function matchVideoRef(token: string): VideoRef | null {
  return firstMatch(VIDEO_ROWS, token);
}

export function matchStickerRef(token: string): StickerRef | null {
  return firstMatch(STICKER_ROWS, token);
}

export function videoHasSummary(site: VideoSiteId): boolean {
  return VIDEO_ROWS.some((row) => row.id === site && row.summary);
}

export function videoHasSubtitles(site: VideoSiteId): boolean {
  return VIDEO_ROWS.some((row) => row.id === site && row.subtitles);
}

export function videoIsAudioOnly(site: VideoSiteId): boolean {
  return VIDEO_ROWS.some((row) => row.id === site && row.audioOnly === true);
}

export function videoHasEpisodes(site: VideoSiteId): boolean {
  return VIDEO_ROWS.some((row) => row.id === site && row.episodes === true);
}

export function videoOpens(site: VideoSiteId): boolean {
  return VIDEO_ROWS.some((row) => row.id === site && row.opens === true);
}

export function videoIsWordsOnly(site: VideoSiteId): boolean {
  return VIDEO_ROWS.some((row) => row.id === site && row.wordsOnly === true);
}

export function withoutShareTitle(text: string): string {
  for (const row of VIDEO_ROWS) {
    const link = row.searchPhrase?.(text);
    if (link) return link;
  }
  for (const row of VIDEO_ROWS) {
    if (!row.shareTitle) continue;
    const flags = row.shareTitle.flags.includes('g') ? row.shareTitle.flags : `${row.shareTitle.flags}g`;
    const block = new RegExp(String.raw`(?:${row.shareTitle.source})\s*(?=(\S+))`, flags);
    for (const found of text.matchAll(block)) {
      if (!row.match(found[1] ?? '')) continue;
      return `${text.slice(0, found.index)} ${text.slice(found.index + found[0].length)}`;
    }
  }
  return text;
}

export function matchLink(text: string): LinkMatch | null {
  return matchPostLink(text) ?? scan(withoutShareTitle(text), matchVideoRef) ?? scan(text, matchStickerRef);
}

export function rowById(id: string): LinkSiteRow | undefined {
  return LINK_SITE_ROWS.find((row) => row.id === id);
}

export function siteLabel(id: string): string {
  return rowById(id)?.label ?? id;
}

export function isMediaOnlyPost(site: PostSiteId, url: string): boolean {
  const row = rowById(site);
  if (row?.shape !== 'post' || !row.mediaOnly) return false;
  return row.mediaOnly(row.match(url) ?? postRef(site, { url, id: '', author: '' }));
}

export function postReadsAsPage(site: PostSiteId): boolean {
  return POST_ROWS.some((row) => row.id === site && row.readsAsPage === true);
}

export function postSiteNames(): string {
  return POST_ROWS.map((row) => row.label).join(', ');
}

export function isAccountPost(site: PostSiteId, url: string): boolean {
  const row = rowById(site);
  if (row?.shape !== 'post' || !row.account) return false;
  const ref = row.match(url);
  return ref ? row.account(ref) : false;
}
