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
import { COMMENT_PAGES, COMMENT_PAGE_SIZE, commentsUrl, danmakuUrl, mergeComments, readCommentPage, readDanmaku, viewerWords } from './bilibiliAudience';
import type { CommentPage } from './bilibiliAudience';
import { PLAYER_LIST_PATH, ownListRequest, pickSubtitle, playerInfoUrl, readSubtitleList, subtitleText, trackOwner, tracksOfVideo } from './bilibiliSubtitles';
import type { SubtitleList, SubtitleTrack } from './bilibiliSubtitles';
import { arr, obj, str } from './jsonPick';
import { signedInOnlyError } from './readAccess';
import type { ReadAccess } from './readAccess';
import { resolveShortLink } from './siteFetch';
import { cuesFromBilibili } from './srt';
import type { SubtitleCue } from './srt';
import { downloadBilibiliStreams } from './bilibiliStreams';
import type { DirectDownloadRequest, StandInWords, TimedSubtitles, TranscriptWants, VideoInfo, VideoSite } from './videoSiteTypes';
import type { YtdlDownloadResult } from '../../youtubeDownload';

const ROOM_FOR_REQUESTS = 'performance.setResourceTimingBufferSize(5000);';

export const VIDEO_DATA_PROBE = `(() => {
  ${ROOM_FOR_REQUESTS}
  if (location.href.includes('selfDef.errorpage')) return { missing: true };
  if (!/(^|\\.)bilibili\\.com$/.test(location.hostname)) return null;
  if (!/^\\/(?:[a-z]{2}(?:-[a-z]{2,4})?\\/)?video\\//i.test(location.pathname)) return { notVideo: location.pathname };
  const state = window.__INITIAL_STATE__;
  if (!state) return null;
  const data = state.videoData;
  if (data && data.redirect_url) return { notVideo: String(data.redirect_url).split('?')[0] };
  return data && data.bvid ? { videoData: JSON.stringify(data) } : { missing: true };
})()`;

function apiScript(url: string): string {
  return `(async () => {
  const response = await fetch(${JSON.stringify(url)}, { credentials: 'include' });
  return await response.text();
})()`;
}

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

export function playurlUrl(bvid: string, cid: number): string {
  return `https://api.bilibili.com/x/player/playurl?bvid=${bvid}&cid=${cid}&fnval=4048&fourk=1&try_look=1&qn=80`;
}

export function viewUrl(id: string): string {
  const query = id.startsWith('av') ? `aid=${id.slice(2)}` : `bvid=${id}`;
  return `https://api.bilibili.com/x/web-interface/wbi/view?${query}`;
}

export const VIEW_ATTEMPTS = 3;
export const VIEW_RETRY_MS = 1_000;

function site(): string {
  return siteLabel('bilibili');
}

function withoutQuery(location: string): string {
  try {
    const url = new URL(location);
    return `${url.host}${url.pathname}`;
  } catch {
    return 'an unreadable address';
  }
}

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

interface PageWants {
  qualities: boolean;
  subtitles: boolean;
  words: boolean;
  viewers: boolean;
}

const NO_SUBTITLE_LIST: SubtitleList = { signedIn: null, tracks: [] };

export interface PageRead {
  data: BilibiliVideoData;
  playurl: unknown;
  subtitles: SubtitleList;
  words: { track: SubtitleTrack; text: string; cues: SubtitleCue[] } | null;
  unsure: boolean;
  viewers: StandInWords | null;
}

function paidError(id: string, what: string): FlowUserError {
  return new FlowUserError('flow.error.videoPaid', { site: site() }, `The bilibili video ${id} is for paying viewers only (${what})`);
}

export const SUBTITLE_LIST_ATTEMPTS = 3;
export const SUBTITLE_RETRY_MS = 1_000;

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

function disturbedList(list: SubtitleList, data: BilibiliVideoData, fromPlayer: boolean): boolean {
  return list.signedIn === null || list.withheld === true || tracksOfVideo(list.tracks, data, fromPlayer).foreign.length > 0;
}

function listShortfall(list: SubtitleList, data: BilibiliVideoData, fromPlayer: boolean): string | null {
  if (list.signedIn === false) return null;
  if (list.signedIn === null) return 'could not be read';
  const wanted = pickSubtitle(list.tracks);
  if (wanted === null) return list.withheld ? 'named subtitles and gave no files for them' : 'was empty';
  return tracksOfVideo(list.tracks, data, fromPlayer).foreign.includes(wanted) ? "named another video's subtitles" : null;
}

export const PLAYER_LIST_REQUESTS_PROBE = `(() => {
  ${ROOM_FOR_REQUESTS}
  const asked = performance.getEntriesByType('resource')
    .map((entry) => entry.name)
    .filter((name) => name.indexOf(${JSON.stringify(`${PLAYER_LIST_PATH}?`)}) !== -1);
  return asked.length ? JSON.stringify(asked) : null;
})()`;

export const PLAYER_LIST_WAIT_MS = 4_000;

async function playerListRequest(page: SitePage, data: BilibiliVideoData, signal?: AbortSignal): Promise<string | null> {
  try {
    const asked = parsedOrNull(await page.waitFor(PLAYER_LIST_REQUESTS_PROBE, PLAYER_LIST_WAIT_MS));
    return ownListRequest(arr(asked).map(str), data);
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  }
}

async function readSubtitles(
  page: SitePage,
  data: BilibiliVideoData,
  words: boolean,
  signal?: AbortSignal,
): Promise<Pick<PageRead, 'subtitles' | 'words' | 'unsure'>> {
  const playersOwn = await playerListRequest(page, data, signal);
  if (!playersOwn) sendLog(`[Ytdl] bilibili: the player was not seen asking for the subtitle list of ${data.bvid} — asking the unsigned one`);
  const fromPlayer = playersOwn !== null;
  const listUrl = playersOwn ?? playerInfoUrl(data.bvid, data.cid);
  const readList = async (fresh: boolean): Promise<SubtitleList> =>
    readSubtitleList(parsedOrNull(await page.evaluate(softApiScript(listUrl, true, fresh))));
  const unreadable = (what: string): FlowUserError =>
    new FlowUserError('flow.error.ytdlInfoUnreadable', { site: site() }, `Could not read the bilibili ${what} of ${data.bvid}`);
  let list = await readList(false);
  let disturbed = disturbedList(list, data, fromPlayer);
  for (let attempt = 1; attempt < SUBTITLE_LIST_ATTEMPTS; attempt++) {
    const shortfall = listShortfall(list, data, fromPlayer);
    if (shortfall === null) break;
    sendLog(`[Ytdl] bilibili: the subtitle list of ${data.bvid} ${shortfall} — asking again`);
    await pause(SUBTITLE_RETRY_MS, signal);
    list = await readList(true);
    disturbed ||= disturbedList(list, data, fromPlayer);
  }
  const { own, foreign } = tracksOfVideo(list.tracks, data, fromPlayer);
  const unsure = list.signedIn !== false && disturbed && own.length === 0;
  if (!words) return { subtitles: list, words: null, unsure };
  if (list.signedIn === null) throw unreadable('subtitle list');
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
    if (isPreviewPlayurl(playurl)) throw paidError(id, 'only a trial clip is streamed');
  }
  if (!wants.subtitles && !wants.words) {
    return { data, playurl, subtitles: NO_SUBTITLE_LIST, words: null, unsure: false, viewers: wants.viewers ? await readViewers(page, data) : null };
  }
  const read = await readSubtitles(page, data, wants.words, signal);
  const viewers = wants.viewers && !read.words?.text && !read.unsure ? await readViewers(page, data) : null;
  return { data, playurl, ...read, viewers };
}

async function readViewers(page: SitePage, data: BilibiliVideoData): Promise<StandInWords | null> {
  const readComments = async (): Promise<CommentPage> => {
    const pages: CommentPage[] = [];
    for (let number = 1; number <= COMMENT_PAGES; number++) {
      const answer = readCommentPage(parsedOrNull(await page.evaluate(softApiScript(commentsUrl(data.aid, number)))));
      pages.push(answer);
      if (answer.comments.length < COMMENT_PAGE_SIZE) break;
    }
    return mergeComments(pages);
  };
  const [comments, danmaku] = await Promise.all([
    readComments(),
    page.evaluate(softApiScript(danmakuUrl(data.cid))).then((xml) => readDanmaku(String(xml ?? ''))),
  ]);
  const words = viewerWords(data, comments, danmaku);
  sendLog(`[Ytdl] bilibili: ${data.bvid} — what viewers wrote: ${comments.comments.length} of ${comments.total} comments, ${danmaku.length} danmaku${words ? '' : ' (nothing to analyze)'}`);
  return words;
}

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

async function menuSubtitles(
  id: string,
  part: number,
  signal: AbortSignal | undefined,
  allowed: boolean,
): Promise<{ list: SubtitleList; unsure: boolean }> {
  if (!allowed) return { list: NO_SUBTITLE_LIST, unsure: false };
  if (!(await getSiteAccountStatus('bilibili'))) return { list: { signedIn: false, tracks: [] }, unsure: false };
  try {
    const read = await readVideo(withAccountPage, id, part, { qualities: false, subtitles: true, words: false, viewers: false }, signal);
    return { list: read.subtitles, unsure: read.unsure };
  } catch (err) {
    if (signal?.aborted) throw err;
    sendLog(`[Ytdl] bilibili: could not read the subtitle list: ${errorText(err)}`);
    return { list: NO_SUBTITLE_LIST, unsure: true };
  }
}

function mayReadSubtitles(access?: Pick<ReadAccess, 'signIn'>): boolean {
  return (access?.signIn ?? 'full') !== 'none';
}

const playurls = new WeakMap<VideoInfo, unknown>();

async function bilibiliInfo(ref: VideoRef, signal?: AbortSignal, access?: Pick<ReadAccess, 'signIn'>): Promise<VideoInfo> {
  const { id, part } = await resolveLink(ref, signal);
  const { data, playurl } = await readVideo(withSitePage, id, part, { qualities: true, subtitles: false, words: false, viewers: false }, signal);
  const maySignIn = mayReadSubtitles(access);
  const { list: subtitles, unsure } = await menuSubtitles(data.bvid, part, signal, maySignIn);
  const video: VideoRef = {
    site: 'bilibili',
    shape: 'video',
    url: bilibiliVideoUrl(data.bvid, part),
    id: data.bvid,
    author: '',
    ...(part > 1 ? { variant: `p=${part}` } : {}),
  };
  const words = subtitles.signedIn === true && pickSubtitle(subtitles.tracks) !== null;
  const noneToRead = !maySignIn || (subtitles.signedIn === true && !words && !unsure);
  const info: VideoInfo = {
    ref: video,
    title: data.title,
    channel: data.owner,
    durationS: data.durationS,
    cover: data.cover,
    summary: true,
    summaryNeedsSignIn: subtitles.signedIn === false,
    ...(noneToRead ? { summaryFromViewers: true as const } : {}),
    ...(!words && unsure ? { subtitlesUnread: true as const } : {}),
    ...(data.parts > 1 ? { part: { index: part, total: data.parts } } : {}),
    ...(words ? { subtitles: (stop?: AbortSignal) => bilibiliSubtitles(video, stop) } : {}),
    choices: (destination, includeSmall = false, limitBytes) => bilibiliChoices(playurl, includeSmall, data.durationS, destination, limitBytes),
  };
  playurls.set(info, playurl);
  return info;
}

async function bilibiliDirect(request: DirectDownloadRequest): Promise<YtdlDownloadResult> {
  const held = playurls.get(request.info);
  const playurl = held ?? playurls.get(await bilibiliInfo(request.info.ref, request.signal, { signIn: 'none' }));
  return downloadBilibiliStreams(request, playurl);
}

export async function readBilibiliWords(ref: VideoRef, signal?: AbortSignal, viewers = false): Promise<PageRead> {
  const { id, part } = await resolveLink(ref, signal);
  return readVideo(withAccountPage, id, part, { qualities: false, subtitles: true, words: true, viewers }, signal);
}

async function visitorViewerWords(ref: VideoRef, signal?: AbortSignal): Promise<StandInWords | null> {
  const { id, part } = await resolveLink(ref, signal);
  const read = await readVideo(withSitePage, id, part, { qualities: false, subtitles: false, words: false, viewers: true }, signal);
  return read.viewers;
}

async function bilibiliTranscript(
  ref: VideoRef,
  signal?: AbortSignal,
  access?: Pick<ReadAccess, 'signIn'>,
  wants?: TranscriptWants,
): Promise<string | StandInWords | null> {
  const viewers = wants?.viewerWords === true;
  const needsSignIn = (): FlowUserError =>
    new FlowUserError('flow.error.videoSummaryNeedsSignIn', { site: site() }, 'bilibili gives subtitles only to a signed-in account');
  if (!mayReadSubtitles(access)) {
    const written = viewers ? await visitorViewerWords(ref, signal) : null;
    if (written) return written;
    throw signedInOnlyError('bilibili', ref.url);
  }
  if (viewers && !(await getSiteAccountStatus('bilibili'))) {
    const written = await visitorViewerWords(ref, signal);
    if (written) return written;
    throw needsSignIn();
  }
  const read = await readBilibiliWords(ref, signal, viewers);
  if (!read.words && read.unsure) {
    throw new FlowUserError('flow.error.subtitlesUnreadable', { site: site() }, `bilibili's subtitle list of ${ref.id} answered for another video this time`);
  }
  if (read.words?.text) return read.words.text;
  if (read.viewers) return read.viewers;
  if (read.subtitles.signedIn === false) throw needsSignIn();
  return null;
}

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
  directDownload: bilibiliDirect,
  downloadArgs: (ref, quality, destination, lowAudio) => bilibiliSiteArgs(ref, quality, destination, lowAudio),
  cookies: { partition: sitePagePartition('bilibili') },
  classify: classifySiteCheckFailure,
  refreshBlocked: refreshToken,
  transcript: bilibiliTranscript,
  chatCover: (info) => coverForChat({ prefix: 'bili', id: info.ref.id, url: info.cover, host: /(^|\.)hdslb\.com$/i }),
};
