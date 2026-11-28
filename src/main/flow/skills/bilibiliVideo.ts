import { coverForChat } from '../../chatMedia';
import { sendLog } from '../../helpers';
import { getSiteAccountStatus } from '../../siteAccounts';
import { SitePageTimeout, renewSitePageCookie, sitePagePartition, withAccountPage, withSitePage } from '../../sitePage';
import { classifySiteCheckFailure } from '../../youtubeDownload/ytdlErrors';
import type { SitePage } from '../../sitePage';
import { errorText } from '../../../shared/errorText';
import { bilibiliVideoUrl, parseResolvedBilibiliUrl } from '../../../shared/linkSites/bilibiliLinks';
import { siteLabel } from '../../../shared/linkSites/rows';
import type { VideoRef } from '../../../shared/linkSites/types';
import { FlowUserError } from '../userError';
import { BILIBILI_TOKEN_COOKIE, bilibiliSiteArgs } from './bilibiliDownload';
import { apiCode, bilibiliChoices, isPaidVideo, isPreviewPlayurl, missingReason, readVideoData } from './bilibiliParse';
import type { BilibiliVideoData } from './bilibiliParse';
import { pickSubtitle, playerInfoUrl, readSubtitleList, subtitleText, trackOwner, tracksOfVideo } from './bilibiliSubtitles';
import type { SubtitleList, SubtitleTrack } from './bilibiliSubtitles';
import { obj, str } from './jsonPick';
import { signedInOnlyError } from './readAccess';
import type { ReadAccess } from './readAccess';
import { resolveShortLink } from './siteFetch';
import { cuesFromBilibili } from './srt';
import type { SubtitleCue } from './srt';
import { downloadBilibiliStreams } from './bilibiliStreams';
import type { DirectDownloadRequest, TimedSubtitles, VideoInfo, VideoSite } from './videoSiteTypes';
import type { YtdlDownloadResult } from '../../youtubeDownload';

/*
 * A bilibili video, read the way its own page reads it: the page in a hidden window
 * (`sitePage.ts`), its `__INITIAL_STATE__.videoData` for the title and part, then the player's own
 * quality list and subtitle list from inside the page (`bilibiliSubtitles.ts`); no signing code.
 *
 * Two windows, two partitions: the quality list is read signed out in the reader's, the same one
 * yt-dlp downloads with, so the menu offers what yt-dlp can fetch; the subtitles in the sign-in's,
 * whose cookies never leave Yobi's own windows.
 */

/**
 * The page's video, or `{ missing }` once the page shows none: bilibili sends a gone video to
 * its home page (`selfDef.errorpage`). `{ notVideo }` (the path it went to) when the video link
 * turned out to be something else: the page moved off `/video/` (a language segment before it, as
 * in `/zh-Hant/video/…` for visitors in Taiwan, is still the video), or its data points elsewhere
 * (`redirect_url`, a series episode the page is about to move to). While the page has not
 * opened or the script check runs there is no state yet: null, keep waiting.
 */
export const VIDEO_DATA_PROBE = `(() => {
  if (location.href.includes('selfDef.errorpage')) return { missing: true };
  if (!/(^|\\.)bilibili\\.com$/.test(location.hostname)) return null;
  if (!/^\\/(?:[a-z]{2}(?:-[a-z]{2,4})?\\/)?video\\//i.test(location.pathname)) return { notVideo: location.pathname };
  const state = window.__INITIAL_STATE__;
  if (!state) return null;
  const data = state.videoData;
  if (data && data.redirect_url) return { notVideo: String(data.redirect_url).split('?')[0] };
  return data && data.bvid ? { videoData: JSON.stringify(data) } : { missing: true };
})()`;

/** Runs a GET on bilibili's API from inside the page (its cookies, its origin) and gives back the body. */
function apiScript(url: string): string {
  return `(async () => {
  const response = await fetch(${JSON.stringify(url)}, { credentials: 'include' });
  return await response.text();
})()`;
}

/**
 * The same GET for a read the video does not depend on (subtitles): "" when it fails, so only a
 * Stop or the read's deadline ends the page. `withCookies` false for bilibili's file host, which
 * the player reads without them.
 */
function softApiScript(url: string, withCookies = true, fresh = false): string {
  const cache = fresh ? `, cache: 'no-store'` : '';
  return `(async () => {
  try {
    const response = await fetch(${JSON.stringify(url)}, { credentials: '${withCookies ? 'include' : 'omit'}'${cache} });
    return response.ok ? await response.text() : '';
  } catch {
    return '';
  }
})()`;
}

function parsedOrNull(body: unknown): unknown {
  try {
    return JSON.parse(String(body));
  } catch {
    return null;
  }
}

/**
 * The quality list the site's own player asks for, from the unsigned endpoint.
 */
export function playurlUrl(bvid: string, cid: number): string {
  return `https://api.bilibili.com/x/player/playurl?bvid=${bvid}&cid=${cid}&fnval=4048&fourk=1&try_look=1&qn=80`;
}

/** Why a page showed no video: the unsigned video-info API says gone or hidden by its code. */
export function viewUrl(id: string): string {
  const query = id.startsWith('av') ? `aid=${id.slice(2)}` : `bvid=${id}`;
  return `https://api.bilibili.com/x/web-interface/wbi/view?${query}`;
}

/** Asking why a page has no video, while the page may be navigating away (about 1 read in 8). */
export const VIEW_ATTEMPTS = 3;
export const VIEW_RETRY_MS = 1_000;

function site(): string {
  return siteLabel('bilibili');
}

/** An address without its query: a share link's carries the sharer's ids. */
function withoutQuery(location: string): string {
  try {
    const url = new URL(location);
    return `${url.host}${url.pathname}`;
  } catch {
    return 'an unreadable address';
  }
}

/** The video a link names: a share link resolved first, then held to the same rules as a pasted one. */
async function resolveLink(ref: VideoRef, signal?: AbortSignal): Promise<{ id: string; part: number }> {
  if (ref.kind !== 'short') return { id: ref.id, part: Number(/^p=(\d+)$/.exec(ref.variant ?? '')?.[1] ?? 1) };
  let location: string | null;
  try {
    location = await resolveShortLink(ref.url, signal);
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new FlowUserError('flow.error.ytdlInfoUnreadable', { site: site() }, `Could not open the bilibili short link: ${errorText(err)}`);
  }
  if (location === null) {
    throw new FlowUserError('flow.error.shortLinkExpired', { site: site() }, 'The bilibili short link has expired');
  }
  const link = parseResolvedBilibiliUrl(location);
  if (!link) {
    throw new FlowUserError('flow.error.linkNotVideo', { site: site() }, `The bilibili short link leads to ${withoutQuery(location)}, not a video`);
  }
  return { id: link.id, part: link.part };
}

/** The asked answer's code, null when the page gave none: it may still be moving to the error page, which ends a script. */
async function viewCode(page: SitePage, id: string): Promise<number | null> {
  const body = await page.evaluate(apiScript(viewUrl(id))).catch(() => '');
  try {
    return apiCode(JSON.parse(String(body)));
  } catch {
    return null;
  }
}

async function missingError(page: SitePage, id: string): Promise<FlowUserError> {
  let code = await viewCode(page, id);
  for (let attempt = 1; code === null && attempt < VIEW_ATTEMPTS; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, VIEW_RETRY_MS));
    code = await viewCode(page, id);
  }
  const reason = missingReason(code);
  if (reason === 'hidden') {
    return new FlowUserError('flow.error.videoHidden', { site: site() }, `The bilibili video ${id} is not visible (${code})`);
  }
  if (reason === 'notFound') {
    return new FlowUserError('flow.error.videoNotFound', { site: site() }, `The bilibili video ${id} does not exist`);
  }
  return new FlowUserError('flow.error.ytdlInfoUnreadable', { site: site() }, `The bilibili page showed no video (${code ?? 'no code'})`);
}

/** What a read asks of the page beyond the video itself. */
interface PageWants {
  /** The player's quality list (the menu, a download): the reader's window only. */
  qualities: boolean;
  /** The subtitle list (whether a summary can be made): the sign-in's window only. */
  subtitles: boolean;
  /** The chosen subtitle track's words (a summary, the connector); implies the list. */
  words: boolean;
}

/** No list read: says nothing about the account or the tracks. */
const NO_SUBTITLE_LIST: SubtitleList = { signedIn: null, tracks: [] };

/** The video's page as read: the qualities, subtitle list and words when asked for. */
export interface PageRead {
  data: BilibiliVideoData;
  playurl: unknown;
  /** `NO_SUBTITLE_LIST` when the list was not asked for. */
  subtitles: SubtitleList;
  /**
   * The track `words` read: its text ("" when the file was empty) and its timed cues (the .srt);
   * null when none was read.
   */
  words: { track: SubtitleTrack; text: string; cues: SubtitleCue[] } | null;
  /**
   * No track of this video's in the end, signed in, and some ask was answered for another video or
   * not at all: whether the video has subtitles is unknown this time, which is never "no subtitles".
   */
  unsure: boolean;
}

function paidError(id: string, what: string): FlowUserError {
  return new FlowUserError('flow.error.videoPaid', { site: site() }, `The bilibili video ${id} is for paying viewers only (${what})`);
}

/**
 * How often the list is asked for while it gives nothing of this video's to read (unreadable, empty
 * while signed in, or the track it would give is another video's), and the wait between asks.
 */
export const SUBTITLE_LIST_ATTEMPTS = 3;
export const SUBTITLE_RETRY_MS = 1_000;

/** The wait between two asks of the list; a Stop ends it at once. */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const stop = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });
}

/** A list answered for another video or not at all: what it says of this one cannot be trusted. */
function disturbedList(list: SubtitleList, data: BilibiliVideoData): boolean {
  return list.signedIn === null || tracksOfVideo(list.tracks, data).foreign.length > 0;
}

/** Why a list is asked again, for the log; null when it is good as it is (or says signed out). */
function listShortfall(list: SubtitleList, data: BilibiliVideoData): string | null {
  if (list.signedIn === false) return null;
  if (list.signedIn === null) return 'could not be read';
  const wanted = pickSubtitle(list.tracks);
  if (wanted === null) return 'was empty';
  return trackOwner(wanted, data) === 'other' ? "named another video's subtitles" : null;
}

/**
 * The subtitle list, and with `words` the chosen track's text. The list failing to read leaves the
 * menu without "summary"; asked for the words, a list or file that cannot be read is an error, not
 * "no subtitles". The endpoint sometimes answers a signed-in read with no tracks, or names another
 * video's machine subtitles (`trackOwner`): either way, for the menu as for the words, it is asked
 * again, uncached, after a wait; another video's tracks are never read, and with nothing of this
 * video's left that is said rather than summing up someone else's words.
 */
async function readSubtitles(
  page: SitePage,
  data: BilibiliVideoData,
  words: boolean,
  signal?: AbortSignal,
): Promise<Pick<PageRead, 'subtitles' | 'words' | 'unsure'>> {
  const readList = async (fresh: boolean): Promise<SubtitleList> =>
    readSubtitleList(parsedOrNull(await page.evaluate(softApiScript(playerInfoUrl(data.bvid, data.cid), true, fresh))));
  const unreadable = (what: string): FlowUserError =>
    new FlowUserError('flow.error.ytdlInfoUnreadable', { site: site() }, `Could not read the bilibili ${what} of ${data.bvid}`);
  let list = await readList(false);
  let disturbed = disturbedList(list, data);
  for (let attempt = 1; attempt < SUBTITLE_LIST_ATTEMPTS; attempt++) {
    const shortfall = listShortfall(list, data);
    if (shortfall === null) break;
    sendLog(`[Ytdl] bilibili: the subtitle list of ${data.bvid} ${shortfall} — asking again`);
    await pause(SUBTITLE_RETRY_MS, signal);
    list = await readList(true);
    disturbed ||= disturbedList(list, data);
  }
  // Signed in and empty on every ask is the video's own answer: it has none. Empty at the end after
  // another video's answer (or none) says nothing either way.
  const unsure = list.signedIn !== false && disturbed && tracksOfVideo(list.tracks, data).own.length === 0;
  if (!words) return { subtitles: list, words: null, unsure };
  if (list.signedIn === null) throw unreadable('subtitle list');
  const { own, foreign } = tracksOfVideo(list.tracks, data);
  const subtitles: SubtitleList = { ...list, tracks: own };
  const track = pickSubtitle(own);
  if (!track) {
    if (foreign.length === 0) return { subtitles, words: null, unsure };
    sendLog(`[Ytdl] bilibili: ${data.bvid} — every subtitle track named another video (${foreign.map((t) => t.lan).join(', ')})`);
    throw new FlowUserError('flow.error.videoSubtitlesMismatch', { site: site() }, `bilibili kept naming another video's subtitles for ${data.bvid}`);
  }
  sendLog(`[Ytdl] bilibili: subtitles of ${data.bvid}: ${track.lan} (${trackOwner(track, data) === 'match' ? 'aid/cid match' : 'no ids in the name'})`);
  const file = parsedOrNull(await page.evaluate(softApiScript(track.url, false)));
  if (file === null) throw unreadable(`${track.lan} subtitles`);
  return { subtitles, words: { track, text: subtitleText(file), cues: cuesFromBilibili(file) }, unsure: false };
}

async function readPage(page: SitePage, id: string, part: number, wants: PageWants, signal?: AbortSignal): Promise<PageRead> {
  const probe = obj(await page.waitFor(VIDEO_DATA_PROBE));
  const elsewhere = str(probe?.notVideo);
  if (elsewhere) {
    throw new FlowUserError('flow.error.linkNotVideo', { site: site() }, `The bilibili video ${id} leads to ${elsewhere}, not a video`);
  }
  const videoData = str(probe?.videoData);
  if (!videoData) throw await missingError(page, id);
  const raw: unknown = JSON.parse(videoData);
  if (isPaidVideo(raw)) throw paidError(id, 'the page says so');
  const data = readVideoData(raw, part);
  if (!data) {
    throw new FlowUserError('flow.error.videoNotFound', { site: site() }, `The bilibili video ${id} has no part ${part}`);
  }
  let playurl: unknown = null;
  if (wants.qualities) {
    playurl = JSON.parse(String(await page.evaluate(apiScript(playurlUrl(data.bvid, data.cid)))));
    const code = apiCode(playurl);
    if (code !== 0) {
      throw new FlowUserError('flow.error.ytdlInfoUnreadable', { site: site() }, `bilibili gave no quality list (code ${code})`);
    }
    // A trial clip in place of the video: never offered as the video's qualities.
    if (isPreviewPlayurl(playurl)) throw paidError(id, 'only a trial clip is streamed');
  }
  if (!wants.subtitles && !wants.words) return { data, playurl, subtitles: NO_SUBTITLE_LIST, words: null, unsure: false };
  return { data, playurl, ...(await readSubtitles(page, data, wants.words, signal)) };
}

/**
 * The video's page read in one of the site's hidden windows (`withSitePage`, the reader's;
 * `withAccountPage`, the sign-in's); every failure in the person's words.
 */
async function readVideo(
  open: typeof withSitePage,
  id: string,
  part: number,
  wants: PageWants,
  signal?: AbortSignal,
): Promise<PageRead> {
  try {
    return await open('bilibili', bilibiliVideoUrl(id, part), signal, (page) => readPage(page, id, part, wants, signal));
  } catch (err) {
    if (signal?.aborted || err instanceof FlowUserError) throw err;
    if (err instanceof SitePageTimeout) {
      throw new FlowUserError('flow.error.videoPageTimeout', { site: site() }, err.message);
    }
    throw new FlowUserError('flow.error.ytdlInfoUnreadable', { site: site() }, `Could not read the bilibili video: ${errorText(err)}`);
  }
}

/**
 * The subtitle list for the menu's "summary", read in the sign-in's window. Signed out there is
 * none to read (subtitles are given only to an account), so no window opens. A read that fails
 * leaves the menu as an unreadable list does, `unsure` (`PageRead.unsure`); a Stop goes up as it is.
 * Not `allowed` the sign-in (someone else's bot message): no list and no "sign in" note — nobody in
 * that chat can sign in.
 */
async function menuSubtitles(
  id: string,
  part: number,
  signal: AbortSignal | undefined,
  allowed: boolean,
): Promise<{ list: SubtitleList; unsure: boolean }> {
  if (!allowed) return { list: NO_SUBTITLE_LIST, unsure: false };
  if (!(await getSiteAccountStatus('bilibili'))) return { list: { signedIn: false, tracks: [] }, unsure: false };
  try {
    const read = await readVideo(withAccountPage, id, part, { qualities: false, subtitles: true, words: false }, signal);
    return { list: read.subtitles, unsure: read.unsure };
  } catch (err) {
    if (signal?.aborted) throw err;
    sendLog(`[Ytdl] bilibili: could not read the subtitle list: ${errorText(err)}`);
    return { list: NO_SUBTITLE_LIST, unsure: true };
  }
}

/**
 * A video's subtitles are the uploader's public text, so the owner's sign-in reads them for anyone
 * who may use the downloader. Absent access = the owner's own runs.
 */
function mayReadSubtitles(access?: Pick<ReadAccess, 'signIn'>): boolean {
  return (access?.signIn ?? 'full') !== 'none';
}

/** The quality list each menu's read found, for the download that follows it (`DirectDownloadRequest.info`). */
const playurls = new WeakMap<VideoInfo, unknown>();

async function bilibiliInfo(ref: VideoRef, signal?: AbortSignal, access?: Pick<ReadAccess, 'signIn'>): Promise<VideoInfo> {
  const { id, part } = await resolveLink(ref, signal);
  const { data, playurl } = await readVideo(withSitePage, id, part, { qualities: true, subtitles: false, words: false }, signal);
  // The video itself is never the sign-in's (the reader's partition). Its subtitles are public text,
  // so every run reads them with the sign-in except one whose bot trigger could not be resolved.
  const { list: subtitles, unsure } = await menuSubtitles(data.bvid, part, signal, mayReadSubtitles(access));
  const video: VideoRef = {
    site: 'bilibili',
    shape: 'video',
    url: bilibiliVideoUrl(data.bvid, part),
    id: data.bvid,
    author: '',
    ...(part > 1 ? { variant: `p=${part}` } : {}),
  };
  // Subtitles are given only to a signed-in account: a summary and an .srt need one, and a track to read.
  const words = subtitles.signedIn === true && pickSubtitle(subtitles.tracks) !== null;
  const info: VideoInfo = {
    ref: video,
    title: data.title,
    channel: data.owner,
    durationS: data.durationS,
    cover: data.cover,
    summary: words,
    summaryNeedsSignIn: subtitles.signedIn === false,
    ...(!words && unsure ? { subtitlesUnread: true as const } : {}),
    ...(data.parts > 1 ? { part: { index: part, total: data.parts } } : {}),
    ...(words ? { subtitles: (stop?: AbortSignal) => bilibiliSubtitles(video, stop) } : {}),
    // Every quality is H.264 with AAC; Telegram may price one with the low AAC so it fits whole.
    choices: (destination, includeSmall = false, limitBytes) => bilibiliChoices(playurl, includeSmall, data.durationS, destination, limitBytes),
  };
  playurls.set(info, playurl);
  return info;
}

/**
 * Yobi's own download, before yt-dlp: the streams of the quality list this menu read (read again,
 * signed out, for an `info` this module did not make), each from its backup addresses when a host
 * refuses (`bilibiliStreams.ts`).
 */
async function bilibiliDirect(request: DirectDownloadRequest): Promise<YtdlDownloadResult> {
  const held = playurls.get(request.info);
  const playurl = held ?? playurls.get(await bilibiliInfo(request.info.ref, request.signal, { signIn: 'none' }));
  return downloadBilibiliStreams(request, playurl);
}

/**
 * A video's page read with its subtitle words in the sign-in's window, for the summary and the
 * connector: the link resolved as the menu resolves it, no quality list asked for.
 */
export async function readBilibiliWords(ref: VideoRef, signal?: AbortSignal): Promise<PageRead> {
  const { id, part } = await resolveLink(ref, signal);
  return readVideo(withAccountPage, id, part, { qualities: false, subtitles: true, words: true }, signal);
}

/**
 * The video's subtitle text for a summary, or null when it has none. Signed out bilibili gives
 * no subtitles at all, so that says why instead of "no subtitles"; a list that never answered for
 * this video alone (`unsure`) is a read that failed this time. For a run whose bot trigger could
 * not be resolved (`none`): said so before any window opens.
 */
async function bilibiliTranscript(ref: VideoRef, signal?: AbortSignal, access?: Pick<ReadAccess, 'signIn'>): Promise<string | null> {
  if (!mayReadSubtitles(access)) throw signedInOnlyError('bilibili', ref.url);
  const { subtitles, words, unsure } = await readBilibiliWords(ref, signal);
  if (subtitles.signedIn === false) {
    throw new FlowUserError('flow.error.videoSummaryNeedsSignIn', { site: site() }, 'bilibili gives subtitles only to a signed-in account');
  }
  if (!words && unsure) {
    throw new FlowUserError('flow.error.subtitlesUnreadable', { site: site() }, `bilibili's subtitle list of ${ref.id} answered for another video this time`);
  }
  return words?.text || null;
}

/**
 * The chosen track's timed cues for an .srt, read as the summary reads its words (the sign-in's
 * window). Signed out since the menu: said so. The menu saw a track, so a list that still gives
 * none after asking again is a read that failed this time, not "no subtitles".
 */
async function bilibiliSubtitles(ref: VideoRef, signal?: AbortSignal): Promise<TimedSubtitles> {
  const { subtitles, words } = await readBilibiliWords(ref, signal);
  if (subtitles.signedIn === false) {
    throw new FlowUserError('flow.error.videoSubtitlesNeedSignIn', { site: site() }, 'bilibili gives subtitles only to a signed-in account');
  }
  if (!words) {
    throw new FlowUserError('flow.error.subtitlesUnreadable', { site: site() }, `bilibili gave no subtitle track for ${ref.id} this time`);
  }
  return { language: words.track.lan, auto: words.track.ai, cues: words.cues };
}

/**
 * yt-dlp was refused (HTTP 412): the video's own page is read again with its page token forgotten
 * so it earns a fresh one, and only a page that went on to show its video counts. A Stop ends it
 * at once; any other failure means no retry.
 */
async function refreshToken(ref: VideoRef, signal?: AbortSignal): Promise<boolean> {
  try {
    return await renewSitePageCookie('bilibili', ref.url, BILIBILI_TOKEN_COOKIE, signal, async (page) => {
      const probe = obj(await page.waitFor(VIDEO_DATA_PROBE));
      if (!str(probe?.videoData)) throw new Error('the page showed no video');
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    sendLog(`[Ytdl] bilibili: could not renew the page token: ${errorText(err)}`);
    return false;
  }
}

export const bilibiliVideo: VideoSite = {
  info: bilibiliInfo,
  // Yobi's own download first, yt-dlp (below) when it fails: yt-dlp asks only a stream's first
  // address, which bilibili's EdgeOne host refuses it (HTTP 567) where the backups answer.
  directDownload: bilibiliDirect,
  // Every quality is H.264 with AAC: where it goes changes the MP3's bitrate and, for a Telegram
  // quality priced with the low AAC, the audio.
  downloadArgs: (ref, quality, destination, lowAudio) => bilibiliSiteArgs(ref, quality, destination, lowAudio),
  // The reader's partition, never the sign-in's: the page read just before the download left its
  // token there.
  cookies: { partition: sitePagePartition('bilibili') },
  classify: classifySiteCheckFailure,
  refreshBlocked: refreshToken,
  transcript: bilibiliTranscript,
  chatCover: (info) => coverForChat({ prefix: 'bili', id: info.ref.id, url: info.cover, host: /(^|\.)hdslb\.com$/i }),
};
