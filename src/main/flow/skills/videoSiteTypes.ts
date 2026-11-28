import type { BlockedRefresh, SiteDownloadHooks } from '../../downloader/downloadVideo';
import type { CookieSource } from '../../downloader/siteCookies';
import type { FetchLimit } from '../../downloader/streamTypes';
import type { YtdlDownloadResult } from '../../youtubeDownload';
import type { SizeLimit, YtdlChoice, YtdlDestination, YtdlPick, YtdlProgressSample } from '../../../shared/ytdl';
import type { VideoRef } from '../../../shared/linkSites/types';
import type { VideoSeries } from '../../../shared/videoEpisodes';
import type { ReadAccess } from './readAccess';
import type { SubtitleCue } from './srt';

/*
 * The shape of a video site's adapter, apart from the table (`videoSites.ts`) so each site's own
 * module can implement it without importing the table that imports it.
 */

/** One subtitle track as read, with the site's timing. */
export interface TimedSubtitles {
  /** The track's language as the site codes it (`en`, `zh-Hant`, `ai-zh`). */
  language: string;
  /** Machine-made: YouTube's automatic captions, bilibili's AI subtitles. */
  auto: boolean;
  cues: SubtitleCue[];
}

/** A video as the menu shows it, whichever site it is on. */
export interface VideoInfo {
  ref: VideoRef;
  title: string;
  channel: string;
  durationS: number;
  /** The cover image's URL; "" when the site gave none. */
  cover: string;
  /**
   * Whether this video can be summed up now: the menu draws "summary" (and says summaries still
   * work while downloads are paused) only then. Never true for a row without `summary`; a site
   * whose words need a sign-in (bilibili) says false while signed out.
   */
  summary: boolean;
  /**
   * No summary because the site gives a video's words only to a signed-in account and this read
   * was signed out: the menu says so in one line (bilibili).
   */
  summaryNeedsSignIn?: boolean;
  /**
   * No summary or subtitles only because the site's subtitle list could not be trusted this time
   * (bilibili: answered for another video, or not at all): never kept for the next read
   * (`readVideoCached`), and an .srt asked for says the read failed, not "no subtitles".
   */
  subtitlesUnread?: true;
  /**
   * The site held the video page back (YouTube's bot check), so this is only what a link preview
   * shows — title, channel, cover; no length, qualities or subtitles. Enough for a link's menu,
   * cut to "analyze" and "download" (which asks again), and a summary; whatever needs the
   * qualities refuses (`flow.error.ytdlBlocked`).
   */
  partial?: true;
  /**
   * The read already found the video has no sound (Vimeo, m3u8): the menu offers no MP3, and says
   * nothing about it being hidden. A typed "mp3" is still turned away at the download.
   */
  noSound?: true;
  /**
   * This video is one part of several under one id (a bilibili video in parts — episodes, or the
   * same video in several languages): which one, of how many. Only that part is downloaded, and
   * the menu says so. Absent for a video in one part.
   */
  part?: { index: number; total: number };
  /**
   * Reads this video's subtitles with their timing, for an .srt file; present exactly when the
   * video has subtitles to read now (the menu draws its "subtitles" button only then). Never on a
   * row without `subtitles`; bilibili leaves it out while signed out. Needs no download tools.
   * Throws the `FlowUserError` the person can act on; empty `cues` when the track had no words.
   */
  subtitles?(signal?: AbortSignal, language?: string): Promise<TimedSubtitles>;
  /**
   * The languages the subtitles come in, when the person may choose (Netflix): each track's tag
   * (what `subtitles`' `language` takes: `ko`, `zh-Hant`, `en-sdh`) and its name as the site gives
   * it, in the site's own order. The menu draws a button for the first of them and lists the rest.
   * Absent for a site that reads one track of its own choosing; `subtitles` then ignores `language`.
   */
  subtitleLanguages?: ReadonlyArray<{ language: string; name: string }>;
  /**
   * The series this video is an episode of (Netflix): every season and episode in the site's
   * order, each episode with its own link, and where this one sits. The menu ends with
   * "episodes", "previous" and "next" from it. Absent for a film, and on a row without `episodes`.
   */
  series?: VideoSeries;
  /**
   * The qualities offered, smallest first, each with a size estimate for what a download to
   * `destination` would most likely pick; under 360p only with `includeSmall` or when nothing larger exists.
   * `limitBytes` is the most the file may be for this person (`downloadLimitBytes`; left out = the
   * Bot API's limit): a site that can swap in a low AAC (`withLowAudio`) prices against it.
   */
  choices(destination: YtdlDestination, includeSmall?: boolean, limitBytes?: SizeLimit): YtdlChoice[];
}

/** What a site that downloads by itself (`VideoSite.download`) is asked for. */
export interface SelfDownloadRequest {
  /** The read that offered the menu (`info`); `info.ref` is the video to download. */
  info: VideoInfo;
  /** A quality the menu offered (the short side), `best`, or `mp3` (the sound alone). */
  pick: YtdlPick;
  destination: YtdlDestination;
  /** `youtube_download`'s job folder: everything is written here, the file included. */
  jobDir: string;
  signal?: AbortSignal;
  /**
   * The most the download may receive, counted as the bytes arrive (`downloadStreams`'
   * `fetchLimit`): the menu's sizes are the playlist's word, this holds the stream to what it
   * really sends. Every site hands it on; none = no limit.
   */
  fetchLimit?: FetchLimit;
  /** Bytes so far against a total (the estimate, when the site has one): the step's progress bar. */
  onProgress?: (sample: YtdlProgressSample) => void;
  /** Fetching is done and FFmpeg is putting the file together. */
  onPostprocess?: () => void;
  onLog?: (line: string) => void;
}

/** What a yt-dlp site's own first try (`YtdlpVideoSite.directDownload`) is asked for. */
export interface DirectDownloadRequest extends SelfDownloadRequest {
  /** The menu priced this Telegram quality with the low AAC (`YtdlChoice.lowAudio`), as `downloadArgs` gets it. */
  lowAudio?: boolean;
}

/**
 * How a video read may go: `signIn` as `ReadAccess`; `interactive` (the person started it at the
 * computer) lets a site show its verification window at once instead of offering it in a
 * notification (YouTube's Google check).
 */
export type VideoReadAccess = Pick<ReadAccess, 'signIn'> & Partial<Pick<ReadAccess, 'interactive'>>;

/** The parts of a video site that do not depend on how it downloads. */
export interface VideoSiteBase {
  /**
   * The menu's read (title, channel, length, cover, qualities with their sizes, whether summary
   * and subtitles are offered). Throws the `FlowUserError` the person can act on: unreadable,
   * live, not started, restricted. `access.signIn` of `none`: a site with a sign-in in Settings
   * (bilibili) reads without it, and offers nothing only it gives (a video's download never needs
   * it); `full`, `posts`, `others` or absent: used when signed in.
   */
  info(ref: VideoRef, signal?: AbortSignal, access?: VideoReadAccess): Promise<VideoInfo>;
  /**
   * The video's own words, or null when there are none. Present exactly when the site's row has
   * `summary` (the menu's "summary" button and the built-ins' summary branch). `access` as `info`'s.
   */
  transcript?(ref: VideoRef, signal?: AbortSignal, access?: Pick<ReadAccess, 'signIn'>): Promise<string | null>;
  /** The cover saved for the desktop chat's menu (a local file), or "" when there is none to show. */
  chatCover?(info: VideoInfo): Promise<string>;
  /**
   * Opens the title for the person to watch, in a window of Yobi's browser for the site; answers
   * with the browser's name once the window is up. Present exactly on a row with `opens`.
   */
  open?(ref: VideoRef): Promise<string>;
  /**
   * What the site's own search lists for a search link (`SEARCH_KIND`), in its order, cut to what
   * one menu holds; empty when it finds nothing. Present exactly on a row with `searchPhrase`.
   */
  search?(ref: VideoRef, signal?: AbortSignal, access?: Pick<ReadAccess, 'signIn'>): Promise<VideoSearchResult[]>;
}

/** One title a site's search lists. */
export interface VideoSearchResult {
  /** The title's own link: picking it is pasting it. */
  url: string;
  title: string;
}

/**
 * A site yt-dlp downloads: what a download asks yt-dlp for, with its cookies. How yt-dlp's
 * failures read and how its log is masked are the site's own hooks (`SiteDownloadHooks`;
 * YouTube's reading by default).
 */
export interface YtdlpVideoSite extends VideoSiteBase, Omit<SiteDownloadHooks, 'refreshBlocked'> {
  /**
   * The site's own yt-dlp options for downloading `ref` (the one `info` returned) at a quality
   * the menu offered (or `best`), or its sound alone as an MP3 (`mp3`, the shared `mp3Args` after
   * the site's own audio selector), going to `destination`: format selector, merge format.
   * `lowAudio`: the menu priced this Telegram quality with the low AAC (`YtdlChoice.lowAudio`), so
   * ask for that first. Never `--` or a cookie option (`cookies` hands those over); throws for a
   * link or quality the site does not take.
   */
  downloadArgs(ref: VideoRef, quality: YtdlPick, destination: YtdlDestination, lowAudio?: boolean): readonly string[];
  /**
   * Yobi's own download, tried before yt-dlp (bilibili: the streams its player is given, each from
   * the backup addresses when its host refuses): as `SelfDownloadVideoSite.download`, with the
   * low-AAC flag. Any failure but a Stop or the size limit (`StreamTooLargeError`) hands the
   * download to yt-dlp, so a site with it is never paused for a yt-dlp that cannot read it.
   */
  directDownload?(request: DirectDownloadRequest): Promise<YtdlDownloadResult>;
  /**
   * Yobi's own download, tried after yt-dlp was refused for good (`blocked` once more after
   * `refreshBlocked`; YouTube: the visionOS player's HLS through Chromium, `youtubeOwnDownload.ts`).
   * Any failure but a Stop ends the download with yt-dlp's refusal, its own reason logged.
   */
  fallbackDownload?(request: DirectDownloadRequest): Promise<YtdlDownloadResult>;
  download?: never;
  /**
   * Whose cookies yt-dlp gets for this site's reads and downloads (`cookies` of `runYtdlpJson` and
   * `runYtdlpDownload`), each call writing its own file; none for a site yt-dlp reads signed out.
   */
  cookies?: CookieSource;
  /**
   * A `blocked` download of `ref` the site can lift itself (bilibili: reload that video's page;
   * YouTube: the visitor session of Yobi's own read of it). True = try once more; `extraArgs` =
   * try once more with those yt-dlp options added.
   */
  refreshBlocked?(ref: VideoRef, signal?: AbortSignal): Promise<BlockedRefresh>;
}

/**
 * A site that reads its own streams (HLS, DASH, a progressive file) and downloads them itself,
 * usually through `downloadStreams` (`downloader/streamDownload.ts`); no yt-dlp is involved.
 * Everything else — the quality menu, the size limits, the MP3 choice,
 * subtitles, saving to Downloads/Yobi, reuse, usage counts and progress — is `youtube_download`'s,
 * as for any other site.
 */
export interface SelfDownloadVideoSite extends VideoSiteBase {
  /**
   * Downloads `request.info.ref` at the pick the menu offered into `request.jobDir` and returns
   * the file (an `.mp4`, or for `mp3` an `.mp3`; its extension names the saved file), checked to
   * hold what it should. Throws the stream errors; `downloadSiteVideo` words them
   * (`streamFailure`), holds the site's download slot and makes a Stop an AbortError.
   */
  download(request: SelfDownloadRequest): Promise<YtdlDownloadResult>;
  downloadArgs?: never;
  directDownload?: never;
  fallbackDownload?: never;
  cookies?: never;
  classify?: never;
  mask?: never;
  refreshBlocked?: never;
}

/** One video site: its info for the menu, its download, and its transcript when it has one. */
export type VideoSite = YtdlpVideoSite | SelfDownloadVideoSite;
