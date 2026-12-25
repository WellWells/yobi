import { MirrorLinks } from '../../downloader/mirrorFetch';
import { downloadStreams } from '../../downloader/streamDownload';
import type { StreamDownloadRequest } from '../../downloader/streamDownload';
import type { FetchLike, StreamRequestOptions } from '../../downloader/streamFetch';
import { StreamFormatError, StreamRefusedError, progressivePlan } from '../../downloader/streamTypes';
import type { SegmentPlan } from '../../downloader/streamTypes';
import { userAgentForUrl } from '../../userAgent';
import type { YtdlDownloadResult } from '../../youtubeDownload';
import { LOW_AAC_MAX_KBPS, MP3_BITRATE_KBPS } from '../../../shared/ytdl';
import type { YtdlPick } from '../../../shared/ytdl';
import { siteLabel } from '../../../shared/linkSites/rows';
import { BILIBILI_PIECE_BYTES } from './bilibiliDownload';
import { avcStreams, playurlTimelength, streamBytes } from './bilibiliParse';
import type { AvcStream } from './bilibiliParse';
import { arr, num, obj, str } from './jsonPick';
import type { Json } from './jsonPick';
import type { DirectDownloadRequest } from './videoSiteTypes';

const HOME = 'https://www.bilibili.com/';

export function isBilibiliMediaHost(host: string): boolean {
  const h = host.toLowerCase();
  return /(^|\.)bilivideo\.(?:com|cn)$/.test(h) || /^upos-[a-z0-9-]+\.akamaized\.net$/.test(h) || /(^|\.)hdslb\.com$/.test(h);
}

export function streamUrls(entry: Json): string[] {
  const base = str(entry.base_url) || str(entry.baseUrl);
  const backups = [...arr(entry.backup_url), ...arr(entry.backupUrl)].map(str);
  return [...new Set([base, ...backups].filter(Boolean))];
}

function audioEntries(playurl: unknown): Json[] {
  return arr(obj(obj(obj(playurl)?.data)?.dash)?.audio).map(obj).filter((a): a is Json => a !== undefined);
}

function largest(entries: readonly Json[]): Json | null {
  return entries.reduce<Json | null>((best, entry) => (!best || num(entry.bandwidth) > num(best.bandwidth) ? entry : best), null);
}

export type BilibiliSound = 'aac' | 'lowAac' | 'any';

export function pickBilibiliSound(playurl: unknown, sound: BilibiliSound): Json | null {
  const all = audioEntries(playurl);
  const aac = all.filter((a) => str(a.codecs).startsWith('mp4a'));
  if (sound === 'lowAac') {
    const low = largest(aac.filter((a) => num(a.bandwidth) > 0 && num(a.bandwidth) <= LOW_AAC_MAX_KBPS * 1_000));
    if (low) return low;
  }
  return largest(aac) ?? (sound === 'any' ? largest(all) : null);
}

export function pickBilibiliPicture(playurl: unknown, pick: Exclude<YtdlPick, 'mp3'>): AvcStream | null {
  const streams = avcStreams(playurl);
  if (pick === 'best') return streams.at(-1) ?? null;
  return streams.find((stream) => stream.lines === pick) ?? null;
}

export interface BilibiliStreamsDeps {
  fetch: FetchLike;
  download: (request: StreamDownloadRequest) => Promise<YtdlDownloadResult>;
}

const defaultDeps: BilibiliStreamsDeps = { fetch: (url, init) => fetch(url, init), download: downloadStreams };

export async function downloadBilibiliStreams(
  request: DirectDownloadRequest,
  playurl: unknown,
  deps: BilibiliStreamsDeps = defaultDeps,
): Promise<YtdlDownloadResult> {
  const { info, pick, destination, signal } = request;
  const label = siteLabel('bilibili');
  const links = new MirrorLinks({ isAllowedHost: isBilibiliMediaHost, label, ...(request.onLog ? { onLog: request.onLog } : {}) });
  const streams: StreamRequestOptions = {
    isAllowedHost: isBilibiliMediaHost,
    headers: { 'User-Agent': userAgentForUrl(HOME), Referer: HOME },
    fetch: links.fetch(deps.fetch),
    ...(signal ? { signal } : {}),
  };
  const plan = (entry: Json, what: string): SegmentPlan => {
    const url = links.add(streamUrls(entry));
    if (!url) throw new StreamRefusedError(`bilibili gave no address Yobi may fetch for the ${what}`);
    return progressivePlan(url, info.durationS, BILIBILI_PIECE_BYTES);
  };
  const common = {
    label,
    jobDir: request.jobDir,
    request: streams,
    ...(request.fetchLimit ? { fetchLimit: request.fetchLimit } : {}),
    ...(request.onProgress ? { onProgress: request.onProgress } : {}),
    ...(request.onPostprocess ? { onPostprocess: request.onPostprocess } : {}),
    ...(request.onLog ? { onLog: request.onLog } : {}),
  };
  if (pick === 'mp3') {
    const sound = pickBilibiliSound(playurl, 'any');
    if (!sound) throw new StreamFormatError(`bilibili listed no sound for ${info.ref.id}`);
    return deps.download({
      ...common,
      audio: plan(sound, 'sound'),
      output: 'mp3',
      mp3: { bitrateKbps: MP3_BITRATE_KBPS[destination], title: info.title, artist: info.channel, ...(info.cover ? { coverUrl: info.cover } : {}) },
    });
  }
  const picture = pickBilibiliPicture(playurl, pick);
  const sound = pickBilibiliSound(playurl, request.lowAudio && destination === 'telegram' ? 'lowAac' : 'aac');
  if (!picture || !sound) throw new StreamFormatError(`bilibili listed no H.264 stream at ${pick} with AAC sound for ${info.ref.id}`);
  return deps.download({
    ...common,
    video: plan(picture.entry, `${picture.lines}p picture`),
    audio: plan(sound, 'sound'),
    output: 'mp4',
    estimateBytes: streamBytes(picture.bandwidth + num(sound.bandwidth), playurlTimelength(playurl, info.durationS)),
  });
}
