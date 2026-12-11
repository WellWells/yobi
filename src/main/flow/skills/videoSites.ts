import { fetchYoutubeVideo } from '../../youtubeTranscript';
import { pickCaptionTrack, readYoutubeCaptions } from '../../youtubeCaptions';
import { fetchYoutubeLinkCard, fetchYoutubeVideoInfo } from '../../youtubeVideoInfo';
import type { YoutubeCaptionTrack, YoutubeLinkCard, YoutubeVideoInfo } from '../../youtubeVideoInfo';
import { youtubeCoverForChat } from '../../chatMedia';
import { clearLastFailure } from '../../downloader/downloadVideo';
import type { SiteDownloadHooks, VideoDownloadOptions } from '../../downloader/downloadVideo';
import { streamFailure } from '../../downloader/streamFailure';
import { StreamTooLargeError, streamAbortError } from '../../downloader/streamTypes';
import type { FetchLimit } from '../../downloader/streamTypes';
import { withDownloadSlot } from '../../downloader/ytdlpInvoke';
import { downloadVideo } from '../../youtubeDownload';
import type { YtdlDownloadResult } from '../../youtubeDownload';
import { youtubeSiteArgs } from '../../youtubeDownload/ytdlArgs';
import { YtdlError } from '../../youtubeDownload/ytdlErrors';
import { refreshYoutubeSession } from '../../youtubeDownload/pageSession';
import { youtubeOwnDownload } from './youtubeOwnDownload';
import { errorText } from '../../../shared/errorText';
import { buildYtdlChoices } from '../../../shared/ytdl';
import type { YtdlDestination, YtdlPick } from '../../../shared/ytdl';
import { isSearchLink, siteLabel } from '../../../shared/linkSites/rows';
import type { VideoRef, VideoSiteId } from '../../../shared/linkSites/types';
import { FlowUserError } from '../userError';
import { offerSiteVerification, requestSiteVerification } from '../../siteVerification';
import { YOUTUBE_CLEARANCE_COOKIES, YOUTUBE_CLEARANCE_PARTITION, isGoogleSorryRedirect, landedPastGoogleCheck } from '../../youtubeClearance';
import { youtubeWatchUrl } from '../../../shared/youtubeUrl';
import { bilibiliVideo } from './bilibiliVideo';
import { m3u8Video } from './m3u8Video';
import { netflixVideo } from './netflixVideo';
import { soundcloudTrack } from './soundcloudTrack';
import { cuesFromJson3 } from './srt';
import { vimeoVideo } from './vimeoVideo';
import type { SelfDownloadVideoSite, TimedSubtitles, VideoInfo, VideoReadAccess, VideoSearchList, VideoSite, YtdlpVideoSite } from './videoSiteTypes';

export type { VideoInfo, VideoSite } from './videoSiteTypes';

export function isYoutubeTurnedAway(message: string): boolean {
  return /^YouTube (?:redirected to (?:www\.)?google\.|answered HTTP 429$)/.test(message);
}

function watchPageFailure(err: unknown, signal: AbortSignal | undefined): unknown {
  if (signal?.aborted) return err;
  const reason = err instanceof Error ? err.message : String(err);
  if (isYoutubeTurnedAway(reason)) return videoPageHeldBack('youtube', reason);
  return new FlowUserError('flow.error.ytdlInfoUnreadable', { site: siteLabel('youtube') }, `Could not read the YouTube video: ${reason}`);
}

async function passGoogleCheck(url: string, interactive: boolean, signal: AbortSignal | undefined): Promise<void> {
  const request = { site: 'youtube', partition: YOUTUBE_CLEARANCE_PARTITION, url, isCleared: landedPastGoogleCheck };
  if (!interactive) throw offerSiteVerification(request);
  await requestSiteVerification({ ...request, signal });
}

async function pastGoogleCheck<T>(
  url: string,
  interactive: boolean,
  signal: AbortSignal | undefined,
  read: () => Promise<T>,
  failure: (err: unknown, signal: AbortSignal | undefined) => unknown,
): Promise<T> {
  try {
    return await read();
  } catch (err) {
    if (signal?.aborted || !isGoogleSorryRedirect(err instanceof Error ? err.message : String(err))) throw failure(err, signal);
  }
  await passGoogleCheck(url, interactive, signal);
  try {
    return await read();
  } catch (again) {
    throw failure(again, signal);
  }
}

function searchFailure(err: unknown, signal: AbortSignal | undefined): unknown {
  if (signal?.aborted) return err;
  const reason = err instanceof Error ? err.message : String(err);
  if (isYoutubeTurnedAway(reason)) return videoPageHeldBack('youtube', reason);
  return new FlowUserError('flow.error.videoSearchUnreadable', { site: siteLabel('youtube') }, `Could not read the YouTube search: ${reason}`);
}

async function youtubeList(ref: VideoRef, plain: boolean, signal?: AbortSignal, access?: VideoReadAccess): Promise<VideoSearchList | null> {
  const [{ youtubeSearchList }, { youtubeService }] = await Promise.all([import('./youtubeSearchMenu'), import('../../youtube/youtubeSource')]);
  return pastGoogleCheck(
    ref.url, access?.interactive === true, signal, () => youtubeSearchList(youtubeService(), ref, plain, signal), searchFailure,
  );
}

async function readYoutubeInfo(videoId: string, signal: AbortSignal | undefined, interactive: boolean): Promise<YoutubeVideoInfo> {
  const site = siteLabel('youtube');
  const info = await pastGoogleCheck(youtubeWatchUrl(videoId), interactive, signal, () => fetchYoutubeVideoInfo(videoId, signal), watchPageFailure);
  if (info.playability === 'live') {
    throw new FlowUserError('flow.error.ytdlLive', {}, 'The YouTube video is a live stream');
  }
  if (info.playability === 'upcoming') {
    throw new FlowUserError('flow.error.ytdlUpcoming', {}, 'The YouTube video has not started yet');
  }
  if (info.playability === 'unplayable') {
    const reason = info.reason || 'unavailable';
    throw new FlowUserError('flow.error.ytdlRestricted', { reason, site }, `YouTube does not play this video: ${reason}`);
  }
  return info;
}

export function videoPageHeldBack(site: VideoSiteId, detail: string): FlowUserError {
  const label = siteLabel(site);
  return new FlowUserError('flow.error.ytdlBlocked', { site: label }, `${label} held the video page back for now (${detail})`);
}

async function botCheckedInfo(ref: VideoRef, signal?: AbortSignal): Promise<VideoInfo> {
  let card: YoutubeLinkCard;
  try {
    card = await fetchYoutubeLinkCard(ref.id, signal);
  } catch (err) {
    if (signal?.aborted) throw err;
    throw videoPageHeldBack('youtube', `bot check, and no link card: ${err instanceof Error ? err.message : String(err)}`);
  }
  return {
    ref,
    title: card.title,
    channel: card.channel,
    durationS: 0,
    cover: card.image,
    summary: true,
    partial: true,
    choices: () => [],
  };
}

async function youtubeInfo(ref: VideoRef, signal?: AbortSignal, access?: VideoReadAccess): Promise<VideoInfo> {
  if (isSearchLink(ref)) throw new FlowUserError('flow.error.ytdlNotYoutube', {}, 'A YouTube search is not a video');
  const info = await readYoutubeInfo(ref.id, signal, access?.interactive === true);
  if (info.playability === 'botCheck') return botCheckedInfo(ref, signal);
  const track = pickCaptionTrack(info.captionTracks, info.defaultCaptionTrack, info.spokenLanguage);
  return {
    ref,
    title: info.title,
    channel: info.channel,
    durationS: info.durationSec,
    cover: info.image,
    summary: track !== null,
    ...(track ? { subtitles: (signal?: AbortSignal) => youtubeSubtitles(ref, track, signal) } : {}),
    choices: (destination, includeSmall = false, limitBytes) => buildYtdlChoices(info.formats, destination, includeSmall, info.durationSec, limitBytes),
  };
}

async function youtubeSubtitles(ref: VideoRef, track: YoutubeCaptionTrack, signal?: AbortSignal): Promise<TimedSubtitles> {
  let file: unknown;
  try {
    file = await readYoutubeCaptions(ref.id, track, signal);
  } catch (err) {
    if (signal?.aborted) throw err;
    const reason = err instanceof Error ? err.message : String(err);
    throw new FlowUserError('flow.error.subtitlesUnreadable', { site: siteLabel('youtube') }, `Could not read the YouTube captions: ${reason}`);
  }
  return { language: track.languageCode, auto: track.asr, cues: cuesFromJson3(file) };
}

async function youtubeTranscript(ref: VideoRef): Promise<string | null> {
  const result = await fetchYoutubeVideo(ref.url).catch(() => null);
  return result?.ok ? result.transcript : null;
}

export const VIDEO_SITES: Record<VideoSiteId, VideoSite> = {
  youtube: {
    info: youtubeInfo,
    downloadArgs: (ref, quality, destination, lowAudio) => youtubeSiteArgs(ref.url, quality, destination, lowAudio),
    cookies: YOUTUBE_CLEARANCE_COOKIES,
    refreshBlocked: (ref, signal) => refreshYoutubeSession(ref.id, signal),
    fallbackDownload: youtubeOwnDownload,
    transcript: youtubeTranscript,
    chatCover: (info) => youtubeCoverForChat(info.ref.id, info.cover),
    searchList: youtubeList,
  },
  bilibili: bilibiliVideo,
  soundcloud: soundcloudTrack,
  vimeo: vimeoVideo,
  netflix: netflixVideo,
  m3u8: m3u8Video,
};

export function pausesForYtdlp(site: VideoSiteId): boolean {
  return VIDEO_SITES[site].directDownload === undefined;
}

export type SiteVideoDownload = Omit<VideoDownloadOptions, 'url' | 'siteArgs' | 'cookies' | 'pausable' | keyof SiteDownloadHooks> & {
  info?: VideoInfo;
  lowAudio?: boolean;
  fetchLimit?: FetchLimit;
};

async function selfDownload(
  site: SelfDownloadVideoSite,
  ref: VideoRef,
  pick: YtdlPick,
  destination: YtdlDestination,
  run: SiteVideoDownload,
): Promise<YtdlDownloadResult> {
  const label = siteLabel(ref.site);
  const { signal } = run;
  return withDownloadSlot(label, signal, async () => {
    try {
      const info = run.info ?? await site.info(ref, signal);
      return await site.download({
        info,
        pick,
        destination,
        jobDir: run.jobDir,
        ...(signal ? { signal } : {}),
        ...(run.fetchLimit ? { fetchLimit: run.fetchLimit } : {}),
        ...(run.onProgress ? { onProgress: run.onProgress } : {}),
        ...(run.onPostprocess ? { onPostprocess: run.onPostprocess } : {}),
        ...(run.onLog ? { onLog: run.onLog } : {}),
      });
    } catch (err) {
      if (signal?.aborted) throw streamAbortError(label);
      throw streamFailure(err, label);
    }
  });
}

async function directFirst(
  direct: NonNullable<YtdlpVideoSite['directDownload']>,
  site: YtdlpVideoSite,
  ref: VideoRef,
  pick: YtdlPick,
  destination: YtdlDestination,
  run: SiteVideoDownload,
): Promise<YtdlDownloadResult | null> {
  const label = siteLabel(ref.site);
  const { signal } = run;
  return withDownloadSlot(label, signal, async () => {
    try {
      const info = run.info ?? await site.info(ref, signal, { signIn: 'none' });
      return await direct.call(site, {
        info,
        pick,
        destination,
        jobDir: run.jobDir,
        ...(signal ? { signal } : {}),
        ...(run.lowAudio ? { lowAudio: true } : {}),
        ...(run.fetchLimit ? { fetchLimit: run.fetchLimit } : {}),
        ...(run.onProgress ? { onProgress: run.onProgress } : {}),
        ...(run.onPostprocess ? { onPostprocess: run.onPostprocess } : {}),
        ...(run.onLog ? { onLog: run.onLog } : {}),
      });
    } catch (err) {
      if (signal?.aborted) throw streamAbortError(label);
      if (err instanceof StreamTooLargeError || err instanceof FlowUserError) throw err;
      run.onLog?.(`[Ytdl] ${label}: Yobi's own download failed (${errorText(err)}) — trying yt-dlp`);
      return null;
    }
  });
}

export async function downloadSiteVideo(
  ref: VideoRef,
  quality: YtdlPick,
  destination: YtdlDestination,
  options: SiteVideoDownload,
): Promise<YtdlDownloadResult> {
  const site = VIDEO_SITES[ref.site];
  if (site.download) return selfDownload(site, ref, quality, destination, options);
  if (site.directDownload) {
    const done = await directFirst(site.directDownload, site, ref, quality, destination, options);
    if (done) return done;
  }
  const { info: _info, fetchLimit: _fetchLimit, lowAudio, ...run } = options;
  const refresh = site.refreshBlocked;
  try {
    return await downloadVideo(ref.site, {
      ...run,
      url: ref.url,
      ...(quality === 'mp3' ? { audioOnly: true } : {}),
      siteArgs: () => (lowAudio ? site.downloadArgs(ref, quality, destination, true) : site.downloadArgs(ref, quality, destination)),
      ...(site.cookies ? { cookies: site.cookies } : {}),
      ...(site.classify ? { classify: site.classify } : {}),
      ...(site.mask ? { mask: site.mask } : {}),
      ...(refresh ? { refreshBlocked: (signal?: AbortSignal) => refresh.call(site, ref, signal) } : {}),
      ...(site.directDownload ? { pausable: false } : {}),
    });
  } catch (err) {
    const fallback = site.fallbackDownload;
    if (!fallback || !(err instanceof YtdlError) || err.category !== 'blocked' || options.signal?.aborted) throw err;
    return ownAfterRefusal(fallback, site, ref, quality, destination, options, err);
  }
}

async function ownAfterRefusal(
  fallback: NonNullable<YtdlpVideoSite['fallbackDownload']>,
  site: YtdlpVideoSite,
  ref: VideoRef,
  pick: YtdlPick,
  destination: YtdlDestination,
  run: SiteVideoDownload,
  refusal: YtdlError,
): Promise<YtdlDownloadResult> {
  const label = siteLabel(ref.site);
  const { signal } = run;
  run.onLog?.(`[Ytdl] ${label}: yt-dlp was refused — Yobi downloads it itself`);
  return withDownloadSlot(label, signal, async () => {
    try {
      const info = run.info ?? await site.info(ref, signal, { signIn: 'none' });
      const result = await fallback.call(site, {
        info,
        pick,
        destination,
        jobDir: run.jobDir,
        ...(signal ? { signal } : {}),
        ...(run.lowAudio ? { lowAudio: true } : {}),
        ...(run.fetchLimit ? { fetchLimit: run.fetchLimit } : {}),
        ...(run.onProgress ? { onProgress: run.onProgress } : {}),
        ...(run.onPostprocess ? { onPostprocess: run.onPostprocess } : {}),
        ...(run.onLog ? { onLog: run.onLog } : {}),
      });
      await clearLastFailure();
      return result;
    } catch (err) {
      if (signal?.aborted) throw streamAbortError(label);
      run.onLog?.(`[Ytdl] ${label}: Yobi's own download failed too (${errorText(err)})`);
      throw refusal;
    }
  });
}
