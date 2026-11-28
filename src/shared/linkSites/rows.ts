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
import { PLAYLIST_KIND, SEARCH_KIND } from './types';
import type {
  LinkMatch, LinkRef, LinkSiteRow, PostRef, PostRow, PostSiteId, StickerRef, StickerRow, VideoRef, VideoRow, VideoSiteId,
} from './types';

function postRef(site: PostSiteId, ref: { url: string; id: string; author: string; kind?: string }): PostRef {
  return { site, shape: 'post', url: ref.url, id: ref.id, author: ref.author, ...(ref.kind ? { kind: ref.kind } : {}) };
}

/** A YouTube video by its id, the link rebuilt as the standard watch URL. */
export function youtubeVideoRef(id: string): VideoRef {
  return { site: 'youtube', shape: 'video', url: youtubeWatchUrl(id), id, author: '' };
}

/** A link to a whole list on a video site (`PLAYLIST_KIND`): taken only to answer that downloads go one at a time. */
function playlistRef(site: VideoSiteId, list: { id: string; url: string }): VideoRef {
  return { site, shape: 'video', url: list.url, id: list.id, author: '', kind: PLAYLIST_KIND };
}

/**
 * The kinds of link a video row takes only to turn away: a whole playlist or collection
 * (`PLAYLIST_KIND`, refused by the download skills) and SoundCloud's `set` (refused by its own
 * read, in its own words).
 */
const LIST_KINDS: ReadonlySet<string> = new Set([PLAYLIST_KIND, 'set']);

/**
 * Whether a link names a whole list rather than one video: a row takes it only to say downloads
 * go one at a time, so a group the bot merely overhears never gets that answer.
 */
export function isListLink(ref: LinkRef): boolean {
  return ref.shape === 'video' && LIST_KINDS.has(ref.kind ?? '');
}

/** Whether a link is a search of its site's titles (`SEARCH_KIND`): a list to pick from, never a video. */
export function isSearchLink(ref: LinkRef | undefined): boolean {
  return ref?.shape === 'video' && ref.kind === SEARCH_KIND;
}

/** What a search link searches for; "" for any other link. */
export function searchQueryOf(ref: LinkRef): string {
  return isSearchLink(ref) ? ref.id.slice(SEARCH_ID_PREFIX.length) : '';
}

const SEARCH_ID_PREFIX = 'search:';

/*
 * Each post row checks the host by pattern before its parser runs, so a token naming another
 * site's host is never handed to this site's parser.
 */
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
  // A story, an account's stories or a highlight: media only, no caption or comments. A share
  // link leads to a post.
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
  // A person's stories: media only, no caption or comments.
  mediaOnly: (ref) => ref.kind === 'story',
};

/*
 * A TikTok video or photo post, or a share link: taken before it is resolved, as a Facebook share
 * link is — the reader follows it and turns away one that leads to no post. A video is a post
 * here, not a quality menu: TikTok serves one picture size, so there is nothing to choose.
 */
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

/*
 * A PTT article, or a mirror's copy of one (pttweb.cc, moptt.tw) read on PTT itself: its text,
 * pictures and push tally forwarded; its pushes analyzed.
 */
const PTT_ROW: PostRow = {
  id: 'ptt',
  label: 'PTT',
  shape: 'post',
  match(token) {
    if (!/(?:^|[./])(?:ptt\.cc|pttweb\.cc|moptt\.tw)\//i.test(token)) return null;
    const ref = parsePttUrl(token);
    return ref ? postRef('ptt', ref) : null;
  },
  pushes: true,
  region: 'tw',
};

/*
 * A Dcard post, a floor of it or a persona's post: the link rebuilt without its share parameters.
 * Its comments are what "analyze" is for, so it is never media-only: the 100 most-liked and up to
 * 10 replies under each of the top 3.
 */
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

/*
 * A Reddit post (text, a picture, a gallery or a video), a share link or a v.redd.it video: taken
 * before a share link is resolved, as a TikTok one is — the reader follows it and turns away one
 * that leads to no post. Its text and media forwarded; the comments its page carries analyzed —
 * the first 25, all the page holds signed out.
 */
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

/*
 * A Weibo post or a video page: its text, pictures and video forwarded, its comments analyzed. A
 * video page is a post here, as a TikTok video is: the reader looks up the post the video belongs
 * to, and the forward takes the best version the chat allows rather than offering a menu.
 */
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

/*
 * A Truth Social post: its text, pictures and video forwarded and analyzed. The site shows its
 * replies to an account only, so a visitor's analysis reads the post alone.
 */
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

/*
 * An app's App Store page: read as a card (what it is, who makes it, this store's price and its
 * in-app purchases), with the description for an "analyze". It has no media and no replies.
 */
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

/*
 * An app's Google Play page: the same card as the App Store's, with what Play shows instead of the
 * in-app purchase items (their price range, ads, installs). It has no media and no replies.
 */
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

/*
 * A YouTube Music link is the same video under the same watch URL; its kind `music` makes the
 * link alone the MP3 rather than the menu (`parseVideoInput`). A video opened inside a playlist
 * (`&list=`) is that video alone, marked `inList` so the menu says the rest is not downloaded; a
 * link to the whole playlist is taken only to say so (`PLAYLIST_KIND`).
 */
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
      return list ? playlistRef('youtube', { id: list, url: youtubePlaylistUrl(list) }) : null;
    }
    const ref: VideoRef = isYoutubeMusicUrl(token) ? { ...youtubeVideoRef(id), kind: 'music' } : youtubeVideoRef(id);
    return strictYoutubeListId(token) ? { ...ref, inList: true } : ref;
  },
};

/**
 * A bilibili video or `b23.tv` share link. A share link is taken as a video before it is resolved
 * (`match` cannot wait on the network): `info` resolves it and turns away one that does not lead
 * to a single video. Its kind is `short` and its id the share code until then. A list player that
 * names the video it plays (`?bvid=`) is that video, marked `inList` as YouTube's `&list=` is.
 * Never a whole list: the connector reads this too, and a list is no video to read.
 */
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

/** The bilibili row's link: a video (`bilibiliVideoRef`), else a whole list, taken only to say downloads go one at a time. */
function bilibiliRowRef(token: string): VideoRef | null {
  const video = bilibiliVideoRef(token);
  if (video) return video;
  const list = parseBilibiliListUrl(token);
  return list ? playlistRef('bilibili', list) : null;
}

/*
 * "summary" is the site's: whether a given video has one is the read's (`VideoInfo.summary`),
 * false while signed out, when bilibili gives no captions.
 */
const BILIBILI_ROW: VideoRow = {
  id: 'bilibili',
  label: 'bilibili',
  shape: 'video',
  summary: true,
  subtitles: true,
  match: bilibiliRowRef,
  shareTitle: BILIBILI_SHARE_TITLE,
};

/**
 * A SoundCloud track, playlist or `on.soundcloud.com` share link, its kind `track`, `set` or
 * `short`. A playlist and a share link are taken before anything is read: `info` turns away a
 * playlist with a note (one track at a time) and resolves a share link.
 */
export function soundcloudRef(token: string): VideoRef | null {
  const link = parseSoundcloudUrl(token);
  return link ? { site: 'soundcloud', shape: 'video', url: link.url, id: link.id, author: link.artist, kind: link.kind } : null;
}

/* Sound only: the menu is the MP3, with no qualities, summary or subtitles. */
const SOUNDCLOUD_ROW: VideoRow = {
  id: 'soundcloud',
  label: 'SoundCloud',
  shape: 'video',
  summary: false,
  subtitles: false,
  audioOnly: true,
  match: soundcloudRef,
};

/**
 * A Vimeo video, the link rebuilt as `https://vimeo.com/<id>` (+ an unlisted video's hash); a
 * whole showcase is taken only to say downloads go one at a time.
 */
export function vimeoVideoRef(token: string): VideoRef | null {
  const link = parseVimeoUrl(token);
  if (link) return { site: 'vimeo', shape: 'video', url: link.url, id: link.id, author: '' };
  const list = parseVimeoListUrl(token);
  return list ? playlistRef('vimeo', list) : null;
}

/*
 * No "summary": only the quality menu, the MP3 and the subtitles (.srt) from the video's own
 * caption tracks, which a given video may not have (`VideoInfo.subtitles`).
 */
const VIMEO_ROW: VideoRow = {
  id: 'vimeo',
  label: 'Vimeo',
  shape: 'video',
  summary: false,
  subtitles: true,
  match: vimeoVideoRef,
};

/** A Netflix title by its link, rebuilt as `https://www.netflix.com/watch/<id>`. */
export function netflixVideoRef(token: string): VideoRef | null {
  const link = parseNetflixUrl(token);
  return link ? { site: 'netflix', shape: 'video', url: link.url, id: link.id, author: '' } : null;
}

/** What the Netflix row takes: a title's link, or a link to Netflix's search page (`SEARCH_KIND`). */
function netflixRowRef(token: string): VideoRef | null {
  const title = netflixVideoRef(token);
  if (title) return title;
  const search = parseNetflixSearchUrl(token);
  return search ? { site: 'netflix', shape: 'video', url: search.url, id: `${SEARCH_ID_PREFIX}${search.query}`, author: '', kind: SEARCH_KIND } : null;
}

/*
 * The title's words only: "analyze" and the subtitles in each language Netflix has for it, read
 * with the account signed in under Settings. No qualities and no MP3: its streams are protected,
 * and Yobi does not download them.
 */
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

/** A bare `.m3u8` playlist link on any host, its id a hash of the link (`m3u8Links.ts`). */
export function m3u8VideoRef(token: string): VideoRef | null {
  const link = parseM3u8Url(token);
  return link ? { site: 'm3u8', shape: 'video', url: link.url, id: link.id, author: '' } : null;
}

/*
 * The stream itself, not a site: no "summary" or subtitles, only the quality menu and the MP3.
 * Last, so a site's row always takes its own links first.
 */
const M3U8_ROW: VideoRow = {
  id: 'm3u8',
  label: 'm3u8',
  shape: 'video',
  summary: false,
  subtitles: false,
  match: m3u8VideoRef,
};

/** A LINE sticker pack, emoji pack or theme by its shop or share link, rebuilt as its shop page. */
export function lineStickerRef(token: string): StickerRef | null {
  const link = parseLineStickerUrl(token);
  return link ? { site: 'linesticker', shape: 'sticker', kind: link.kind, url: link.url, id: link.id, author: '' } : null;
}

/*
 * Neither a post nor a video: a sticker shop product, answered with a menu — here a LINE sticker or
 * emoji pack's zip and the Telegram sets made from it, a theme's previews and its unpacked pictures.
 * The id stays `linesticker`: the built-in flows, the use count and the recognition switch hang on it.
 */
const LINE_STICKER_ROW: StickerRow = {
  id: 'linesticker',
  label: 'LINE STORE',
  shape: 'sticker',
  match: lineStickerRef,
};

/** A Kakao emoticon pack by its shop or share link; a share link keeps its own form until it is read. */
export function kakaoStickerRef(token: string): StickerRef | null {
  const link = parseKakaoStickerUrl(token);
  return link ? { site: 'kakaoemoticon', shape: 'sticker', kind: link.kind, url: link.url, id: link.id, author: '' } : null;
}

/* A Kakao emoticon pack, answered with the same menu as a LINE pack: its zip and the Telegram sets made from it. */
const KAKAO_STICKER_ROW: StickerRow = {
  id: 'kakaoemoticon',
  label: 'Kakao',
  shape: 'sticker',
  match: kakaoStickerRef,
};

/** Every link site, in the order a token is tried against them. The order is behaviour. */
export const LINK_SITE_ROWS: readonly LinkSiteRow[] = [
  X_ROW, THREADS_ROW, INSTAGRAM_ROW, FACEBOOK_ROW, TIKTOK_ROW, PTT_ROW, DCARD_ROW, REDDIT_ROW, WEIBO_ROW, TRUTH_SOCIAL_ROW, ...COMMUNITY_ROWS, APP_STORE_ROW, GOOGLE_PLAY_ROW, LINE_STICKER_ROW, KAKAO_STICKER_ROW, YOUTUBE_ROW, BILIBILI_ROW, SOUNDCLOUD_ROW, VIMEO_ROW, NETFLIX_ROW, M3U8_ROW,
];

const POST_ROWS = LINK_SITE_ROWS.filter((row): row is PostRow => row.shape === 'post');
const VIDEO_ROWS = LINK_SITE_ROWS.filter((row): row is VideoRow => row.shape === 'video');
const STICKER_ROWS = LINK_SITE_ROWS.filter((row): row is StickerRow => row.shape === 'sticker');

/** The first token any row takes, and the other tokens as the prompt. */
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

/**
 * The first post link in `text` and the words around it. Telegram's `<link>` is unwrapped for a
 * post, never for a video.
 */
export function matchPostLink(text: string): LinkMatch<PostRef> | null {
  return scan(text, (token) => firstMatch(POST_ROWS, token.replace(/^<|>$/g, '')));
}

/** The video a single token links to, whichever video row takes it; null when none does. */
export function matchVideoRef(token: string): VideoRef | null {
  return firstMatch(VIDEO_ROWS, token);
}

/** The sticker pack a single token links to; null when no sticker row takes it. */
export function matchStickerRef(token: string): StickerRef | null {
  return firstMatch(STICKER_ROWS, token);
}

/** Whether `site`'s menu offers "summary" (its row's `summary`). */
export function videoHasSummary(site: VideoSiteId): boolean {
  return VIDEO_ROWS.some((row) => row.id === site && row.summary);
}

/** Whether `site`'s menu offers "subtitles" (its row's `subtitles`). */
export function videoHasSubtitles(site: VideoSiteId): boolean {
  return VIDEO_ROWS.some((row) => row.id === site && row.subtitles);
}

/** Whether `site` has sound only (its row's `audioOnly`): the menu is its MP3 alone. */
export function videoIsAudioOnly(site: VideoSiteId): boolean {
  return VIDEO_ROWS.some((row) => row.id === site && row.audioOnly === true);
}

/** Whether `site`'s titles can be episodes of a series (its row's `episodes`): the menu offers the series' other episodes. */
export function videoHasEpisodes(site: VideoSiteId): boolean {
  return VIDEO_ROWS.some((row) => row.id === site && row.episodes === true);
}

/** Whether `site`'s menu offers "open" (its row's `opens`): the title opened to watch, in Yobi's browser for the site or the site's app. */
export function videoOpens(site: VideoSiteId): boolean {
  return VIDEO_ROWS.some((row) => row.id === site && row.opens === true);
}

/** Whether `site` gives a video's words only (its row's `wordsOnly`): no qualities, no MP3. */
export function videoIsWordsOnly(site: VideoSiteId): boolean {
  return VIDEO_ROWS.some((row) => row.id === site && row.wordsOnly === true);
}

/**
 * `text` with a video row's own share title taken out (the bracketed title a site's share button
 * puts before a `b23.tv` link, the row's `shareTitle`): the first such block that stands directly
 * before — whitespace at most between — a link that row takes. This is the one exception to
 * "anything beside a link is a question for the agent": any other block, one after the link, or
 * one before another site's link stays as written, words beside the link. A whole message that
 * searches a site by words (a row's `searchPhrase`: "Netflix JOJO") comes back as the search link
 * it stands for.
 */
export function withoutShareTitle(text: string): string {
  // A message that searches a site by words is read as the search link it stands for.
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

/**
 * The link a message is about: a post link anywhere in it wins over a video link ("YouTube link +
 * X link" is an X post with words); only a message with no post link is looked at for a video,
 * its site's share title read as part of the link (`withoutShareTitle`). A second link is just a
 * word beside the first, which makes the message the agent's. A sticker pack link is looked for
 * last.
 */
export function matchLink(text: string): LinkMatch | null {
  return matchPostLink(text) ?? scan(withoutShareTitle(text), matchVideoRef) ?? scan(text, matchStickerRef);
}

export function rowById(id: string): LinkSiteRow | undefined {
  return LINK_SITE_ROWS.find((row) => row.id === id);
}

/** The site's own name (its row's `label`), the id itself for one the table does not know. */
export function siteLabel(id: string): string {
  return rowById(id)?.label ?? id;
}

/**
 * Whether a post link carries media only (an Instagram story): no caption or replies to analyze,
 * so no "analyze" button. A link its row cannot read back counts as one with no kind.
 */
export function isMediaOnlyPost(site: PostSiteId, url: string): boolean {
  const row = rowById(site);
  if (row?.shape !== 'post' || !row.mediaOnly) return false;
  return row.mediaOnly(row.match(url) ?? postRef(site, { url, id: '', author: '' }));
}

/** Whether the page reader reads this post site too (its row's `readsAsPage`). */
export function postReadsAsPage(site: PostSiteId): boolean {
  return POST_ROWS.some((row) => row.id === site && row.readsAsPage === true);
}

/** The post sites' names as a list, for an error that says which links a step takes. */
export function postSiteNames(): string {
  return POST_ROWS.map((row) => row.label).join(', ');
}

/** Whether a post link names a whole account (an Instagram profile): its "analyze" sums up the account. */
export function isAccountPost(site: PostSiteId, url: string): boolean {
  const row = rowById(site);
  if (row?.shape !== 'post' || !row.account) return false;
  const ref = row.match(url);
  return ref ? row.account(ref) : false;
}
