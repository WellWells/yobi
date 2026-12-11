import type { KakaoProductKind } from './kakaoStickerLinks';
import type { LineProductKind } from './lineStickerLinks';

export type PostSiteId = 'x' | 'threads' | 'instagram' | 'facebook' | 'tiktok' | 'ptt' | 'dcard' | 'reddit' | 'weibo' | 'truthsocial'
  | 'bluesky' | 'mastodon' | 'linkedin' | 'pinterest' | 'tumblr' | 'zhihu' | 'douban' | 'ninegag' | 'px500' | 'snapchat' | 'odysee' | 'okru' | 'fourchan' | 'pixnet'
  | 'vocus' | 'matters' | 'udnblog' | 'walkerland' | 'gamerhome' | 'ithelp' | 'hackmd' | 'ifoodie' | 'uniqlo' | 'gu'
  | 'appstore' | 'googleplay';
export type VideoSiteId = 'youtube' | 'bilibili' | 'soundcloud' | 'vimeo' | 'netflix' | 'm3u8';
export type StickerSiteId = 'linesticker' | 'kakaoemoticon';
export type StickerProductKind = LineProductKind | KakaoProductKind;
export type LinkSiteId = PostSiteId | VideoSiteId | StickerSiteId;

interface RefBase {
  url: string;
  id: string;
  author: string;
  kind?: string;
}

export interface PostRef extends RefBase {
  site: PostSiteId;
  shape: 'post';
}

export interface VideoRef extends RefBase {
  site: VideoSiteId;
  shape: 'video';
  variant?: string;
  inList?: true;
}

export const PLAYLIST_KIND = 'playlist';

export const SEARCH_KIND = 'search';

export interface StickerRef extends RefBase {
  site: StickerSiteId;
  shape: 'sticker';
  kind: StickerProductKind;
}

export type LinkRef = PostRef | VideoRef | StickerRef;

export interface LinkMatch<R extends LinkRef = LinkRef> {
  ref: R;
  prompt: string;
}

export interface PostRow {
  id: PostSiteId;
  label: string;
  shape: 'post';
  match(token: string): PostRef | null;
  mediaOnly?(ref: PostRef): boolean;
  account?(ref: PostRef): boolean;
  pushes?: boolean;
  analysisReplies?: number;
  readsAsPage?: true;
  region?: LinkSiteRegion;
}

export type LinkSiteRegion = 'tw';

export interface VideoRow {
  id: VideoSiteId;
  label: string;
  shape: 'video';
  match(token: string): VideoRef | null;
  summary: boolean;
  story?: boolean;
  searchPhrase?(text: string): string | null;
  subtitles: boolean;
  audioOnly?: boolean;
  wordsOnly?: boolean;
  episodes?: boolean;
  opens?: boolean;
  shareTitle?: RegExp;
  region?: LinkSiteRegion;
}

export interface StickerRow {
  id: StickerSiteId;
  label: string;
  shape: 'sticker';
  match(token: string): StickerRef | null;
  region?: LinkSiteRegion;
}

export type LinkSiteRow = PostRow | VideoRow | StickerRow;
