import type { KakaoProductKind } from './kakaoStickerLinks';
import type { LineProductKind } from './lineStickerLinks';

/** The sites whose links Yobi reads as a post: text, media and replies. */
export type PostSiteId = 'x' | 'threads' | 'instagram' | 'facebook' | 'tiktok' | 'ptt' | 'dcard' | 'reddit' | 'weibo' | 'truthsocial'
  | 'bluesky' | 'mastodon' | 'linkedin' | 'pinterest' | 'tumblr' | 'zhihu' | 'douban' | 'ninegag' | 'px500' | 'snapchat' | 'odysee' | 'okru' | 'fourchan'
  | 'appstore' | 'googleplay';
/**
 * The sites whose links Yobi reads as a video with a quality menu (SoundCloud's: its MP3 alone),
 * and a bare HLS playlist link on any host (`m3u8`).
 */
export type VideoSiteId = 'youtube' | 'bilibili' | 'soundcloud' | 'vimeo' | 'netflix' | 'm3u8';
/**
 * The sites whose links Yobi reads as a shop product (a LINE sticker or emoji pack, a theme, a Kakao
 * emoticon pack): a menu of what can be made of it.
 */
export type StickerSiteId = 'linesticker' | 'kakaoemoticon';
/** What a sticker shop link sells. */
export type StickerProductKind = LineProductKind | KakaoProductKind;
export type LinkSiteId = PostSiteId | VideoSiteId | StickerSiteId;

interface RefBase {
  /** The link rebuilt from its id: nothing else the person typed reaches a request. */
  url: string;
  id: string;
  /** "" where the link names no account. */
  author: string;
  /**
   * The site parser's own kind of link (an Instagram `story`, a Facebook `share`, a TikTok
   * `photo`, a YouTube Music `music`), when it has one.
   */
  kind?: string;
}

export interface PostRef extends RefBase {
  site: PostSiteId;
  shape: 'post';
}

export interface VideoRef extends RefBase {
  site: VideoSiteId;
  shape: 'video';
  /**
   * Which file of the id this link is, when one id holds several (a bilibili part, `p=2`): part
   * of the download's reuse key. Absent for a site with one file per id (YouTube).
   */
  variant?: string;
  /**
   * The link opens this video inside a list (YouTube's `&list=`: a playlist, a mix, Watch later):
   * only this one video is downloaded, and the menu says so.
   */
  inList?: true;
}

/**
 * A `VideoRef.kind` for a link to a whole list (a YouTube playlist, a bilibili collection, a Vimeo
 * showcase): taken only to answer that downloads go one video at a time.
 */
export const PLAYLIST_KIND = 'playlist';

/**
 * A `VideoRef.kind` for a search of a site's titles (Netflix): answered with a list of what the
 * site found, each a button that pastes its title's link. Never a video itself.
 */
export const SEARCH_KIND = 'search';

export interface StickerRef extends RefBase {
  site: StickerSiteId;
  shape: 'sticker';
  /** What the shop link sells: a LINE sticker pack, emoji pack or theme, or a Kakao emoticon pack. */
  kind: StickerProductKind;
}

export type LinkRef = PostRef | VideoRef | StickerRef;

/** A link found in a message and what the person wrote around it ("" for a bare link). */
export interface LinkMatch<R extends LinkRef = LinkRef> {
  ref: R;
  prompt: string;
}

export interface PostRow {
  id: PostSiteId;
  /** The site's own name, never translated. */
  label: string;
  shape: 'post';
  /** One whitespace-free token, already out of Telegram's `<…>`; null when it is not this site's post. */
  match(token: string): PostRef | null;
  /** A link with media only, no caption or replies to analyze (an Instagram story). */
  mediaOnly?(ref: PostRef): boolean;
  /** A link naming a whole account (an Instagram profile): a menu of its posts, an analysis of the account. */
  account?(ref: PostRef): boolean;
  /**
   * Its replies are pushes (PTT's push, boo and arrow marks): hundreds of one-line verdicts under an article. Its
   * "analyze" reads them by a character budget, sampled when they do not fit, with a prompt of
   * their own.
   */
  pushes?: boolean;
  /**
   * How many replies the site's "analyze" reads at most, when it is not the usual 40 (Dcard: its
   * 100 most-liked comments and the replies under the top three). Only this site's prompt grows.
   */
  analysisReplies?: number;
  /**
   * The page reader reads this site's posts too, pictures included: a bot message whose link the
   * row does not take (its switch is off, or the person has no download grant) is still forwarded
   * as a page.
   */
  readsAsPage?: true;
  /** Only read in this region (`tw`: Taiwan): its switch in Settings is shown, and on, there alone. */
  region?: LinkSiteRegion;
}

/** Where a site is read: `tw` is Taiwan. A row without one is read everywhere. */
export type LinkSiteRegion = 'tw';

export interface VideoRow {
  id: VideoSiteId;
  label: string;
  shape: 'video';
  /** One whitespace-free token exactly as typed; null when it is not this site's video. */
  match(token: string): VideoRef | null;
  /**
   * Whether the menu offers "summary": the site's adapter reads the video's own words
   * (`VIDEO_SITES[site].transcript`). Without it the summary word beside a link is not the menu's,
   * and the site's built-ins have no summary branch.
   */
  summary: boolean;
  /**
   * The site's titles are films and episodes (Netflix): "summary" tells their story, by the story
   * style chosen in Settings, in place of the general video summary template.
   */
  story?: boolean;
  /**
   * A message that searches the site by words instead of a link ("Netflix JOJO"), as the search
   * link the row takes; null when the message is not such a phrase.
   */
  searchPhrase?(text: string): string | null;
  /**
   * Whether the menu offers "subtitles" (an .srt file Yobi builds from the video's timed captions,
   * `VideoInfo.subtitles`). Without it the subtitles word beside a link is not the menu's.
   */
  subtitles: boolean;
  /**
   * The site has sound only (SoundCloud): its menu offers the MP3 alone, and a quality word beside
   * its link (720, best) is not the menu's.
   */
  audioOnly?: boolean;
  /**
   * The site gives a video's words only, never a file of it (Netflix: its streams are protected):
   * its menu offers "analyze" and the subtitles alone, and a quality or MP3 word beside its link
   * is not the menu's.
   */
  wordsOnly?: boolean;
  /**
   * The site's titles can be episodes of a series (Netflix): an episode's menu offers the series'
   * other episodes ("episodes", "previous", "next"), and the episodes words beside its link are the
   * menu's. A title that is no episode answers them with its own menu.
   */
  episodes?: boolean;
  /**
   * The menu offers "open" (Netflix, whose video Yobi never downloads): at the computer the title
   * opens in Yobi's browser for the site (`VIDEO_SITES[site].open`); in a bot chat the button is
   * the title's link, which a phone hands to the site's app. The open word beside its link is the menu's.
   */
  opens?: boolean;
  /**
   * The title block the site's own share button writes before its link (bilibili's bracketed
   * title ending in the site name), matched as one block: when it stands directly before a link
   * this row takes, it is read as part of that link, not as words beside it.
   */
  shareTitle?: RegExp;
  region?: LinkSiteRegion;
}

export interface StickerRow {
  id: StickerSiteId;
  label: string;
  shape: 'sticker';
  /** One whitespace-free token exactly as typed; null when it is not this shop's pack. */
  match(token: string): StickerRef | null;
  region?: LinkSiteRegion;
}

export type LinkSiteRow = PostRow | VideoRow | StickerRow;
