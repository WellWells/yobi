import type { HlsMaster, HlsRendition, HlsVariant } from '../../downloader/hlsPlaylist';
import { isH264, shortSide } from '../../downloader/streamChoices';
import { downloadStreams } from '../../downloader/streamDownload';
import { hostAllowlist } from '../../downloader/streamFetch';
import type { StreamRequestOptions } from '../../downloader/streamFetch';
import { readHlsMedia, readHlsPlaylist } from '../../downloader/streamRead';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { youtubeClearanceCookie } from '../../youtubeClearance';
import { stayOnHosts } from './siteFetch';
import { readYoutubePageSession } from '../../youtubeDownload/pageSession';
import type { YtdlDownloadResult } from '../../youtubeDownload';
import { MP3_BITRATE_KBPS } from '../../../shared/ytdl';
import type { DirectDownloadRequest } from './videoSiteTypes';

const PLAYER_URL = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
const YOUTUBE_ORIGIN = 'https://www.youtube.com';

export const VISIONOS_CLIENT = {
  clientName: 'VISIONOS',
  clientVersion: '1.02',
  deviceMake: 'Apple',
  deviceModel: 'RealityDevice17,1',
  osName: 'visionOS',
  osVersion: '26.5.23O471',
  hl: 'en',
  timeZone: 'UTC',
  utcOffsetMinutes: 0,
} as const;
const VISIONOS_CLIENT_ID = '101';

export function visionosPlayerBody(videoId: string): string {
  return JSON.stringify({ context: { client: VISIONOS_CLIENT }, videoId, contentCheckOk: true, racyCheckOk: true });
}

export function hlsManifestOf(answer: string): string {
  let data: { playabilityStatus?: { status?: unknown }; streamingData?: { hlsManifestUrl?: unknown } };
  try {
    data = JSON.parse(answer) as typeof data;
  } catch {
    throw new Error('the player answered no JSON');
  }
  const status = data.playabilityStatus?.status;
  if (status !== 'OK') throw new Error(`the player answered ${typeof status === 'string' ? status : 'no status'}`);
  const url = data.streamingData?.hlsManifestUrl;
  if (typeof url !== 'string' || !url) throw new Error('the player answer has no HLS master');
  return url;
}

function googlevideoRequest(signal?: AbortSignal): StreamRequestOptions {
  return { isAllowedHost: hostAllowlist(['googlevideo.com', 'ytimg.com']), ...(signal ? { signal } : {}) };
}

async function readMaster(videoId: string, signal: AbortSignal | undefined): Promise<HlsMaster> {
  const session = await readYoutubePageSession(videoId, signal);
  if (!session) throw new Error('the watch page gave no session');
  const pass = await youtubeClearanceCookie();
  const { status, text } = await fetchRawResponse(PLAYER_URL, {
    headers: {
      'User-Agent': userAgentForUrl(PLAYER_URL),
      'X-Youtube-Client-Name': VISIONOS_CLIENT_ID,
      'X-Youtube-Client-Version': VISIONOS_CLIENT.clientVersion,
      'X-Goog-Visitor-Id': decodeURIComponent(session.visitorData),
      ...(pass ? { Cookie: pass } : {}),
    },
    origin: YOUTUBE_ORIGIN,
    post: { contentType: 'application/json', body: visionosPlayerBody(videoId) },
    validateRedirectHost: stayOnHosts('YouTube', (host) => host === 'www.youtube.com'),
    ...(signal ? { signal } : {}),
  });
  if (status >= 400) throw new Error(`the player answered HTTP ${status}`);
  const playlist = await readHlsPlaylist(hlsManifestOf(text), googlevideoRequest(signal));
  if (!playlist.master) throw new Error('the HLS link is no master playlist');
  return playlist.master;
}

function protoFields(bytes: Buffer): Array<[number, Buffer]> {
  const fields: Array<[number, Buffer]> = [];
  let at = 0;
  const varint = (): number => {
    let value = 0;
    for (let shift = 0; at < bytes.length && shift < 35; shift += 7) {
      const byte = bytes[at++];
      value += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) return value;
    }
    throw new Error('bad varint');
  };
  while (at < bytes.length) {
    const tag = varint();
    const wire = tag & 7;
    if (wire === 2) {
      const length = varint();
      if (at + length > bytes.length) throw new Error('bad length');
      fields.push([tag >>> 3, bytes.subarray(at, at + length)]);
      at += length;
    } else if (wire === 0) {
      varint();
    } else if (wire === 1) {
      at += 8;
    } else if (wire === 5) {
      at += 4;
    } else {
      throw new Error(`wire type ${wire}`);
    }
  }
  return fields;
}

export function youtubeXtags(rendition: Pick<HlsRendition, 'attributes'>): Map<string, string> {
  const tags = new Map<string, string>();
  const raw = rendition.attributes?.['YT-EXT-XTAGS'];
  if (!raw) return tags;
  try {
    for (const [field, pair] of protoFields(Buffer.from(raw, 'base64url'))) {
      if (field !== 1) continue;
      const parts = new Map(protoFields(pair));
      const key = parts.get(1)?.toString('utf8');
      const value = parts.get(2)?.toString('utf8');
      if (key && value !== undefined) tags.set(key, value);
    }
  } catch {
    return new Map();
  }
  return tags;
}

export function originalAudio(renditions: readonly HlsRendition[], groupId: string): HlsRendition | null {
  const group = renditions.filter((r) => r.type === 'AUDIO' && r.groupId === groupId && r.url);
  return group.find((r) => youtubeXtags(r).get('acont') === 'original') ?? group.find((r) => r.default) ?? group[0] ?? null;
}

function richer(a: HlsVariant, b: HlsVariant): HlsVariant {
  const fps = (b.frameRate ?? 0) - (a.frameRate ?? 0);
  if (fps !== 0) return fps > 0 ? b : a;
  return b.bandwidth > a.bandwidth ? b : a;
}

export function variantFor(master: HlsMaster, pick: number | 'best'): HlsVariant | null {
  const pictures = master.variants.filter((v) => v.width && v.height && v.audioGroup);
  const h264 = pictures.filter((v) => isH264(v.codecs));
  const at = (pool: HlsVariant[], lines: number): HlsVariant[] => pool.filter((v) => shortSide(v) === lines);
  let pool: HlsVariant[];
  if (pick === 'best') {
    const top = Math.max(...h264.map((v) => shortSide(v) ?? 0));
    pool = at(h264, top);
  } else {
    pool = at(h264, pick);
    if (pool.length === 0) pool = at(pictures, pick);
  }
  return pool.length > 0 ? pool.reduce(richer) : null;
}

function mp3Audio(master: HlsMaster): HlsRendition | null {
  const top = variantFor(master, 'best');
  return top?.audioGroup ? originalAudio(master.renditions, top.audioGroup) : null;
}

function menuEstimate(request: DirectDownloadRequest): number | null {
  if (request.pick === 'mp3') {
    const seconds = request.info.durationS;
    return seconds > 0 ? Math.round((seconds * MP3_BITRATE_KBPS[request.destination] * 1_000) / 8) : null;
  }
  const choices = request.info.choices(request.destination, true);
  const choice = request.pick === 'best' ? choices.at(-1) : choices.find((c) => c.quality === request.pick);
  return choice?.sizeBytes ?? null;
}

export async function youtubeOwnDownload(request: DirectDownloadRequest): Promise<YtdlDownloadResult> {
  const { info, pick, signal } = request;
  const master = await readMaster(info.ref.id, signal);
  const streams = googlevideoRequest(signal);
  const common = {
    label: 'YouTube',
    jobDir: request.jobDir,
    request: streams,
    estimateBytes: menuEstimate(request),
    ...(request.fetchLimit ? { fetchLimit: request.fetchLimit } : {}),
    ...(request.onProgress ? { onProgress: request.onProgress } : {}),
    ...(request.onPostprocess ? { onPostprocess: request.onPostprocess } : {}),
    ...(request.onLog ? { onLog: request.onLog } : {}),
  };
  if (pick === 'mp3') {
    const sound = mp3Audio(master);
    if (!sound?.url) throw new Error('the HLS master has no sound');
    return downloadStreams({
      ...common,
      audio: await readHlsMedia(sound.url, streams),
      output: 'mp3',
      mp3: { bitrateKbps: MP3_BITRATE_KBPS[request.destination], title: info.title, artist: info.channel, ...(info.cover ? { coverUrl: info.cover } : {}) },
    });
  }
  const picture = variantFor(master, pick);
  if (!picture) throw new Error(`the HLS master has no ${pick === 'best' ? 'H.264' : `${pick}p`} picture`);
  const sound = picture.audioGroup ? originalAudio(master.renditions, picture.audioGroup) : null;
  if (!sound?.url) throw new Error('the HLS master has no sound for the picture');
  const [video, audio] = await Promise.all([readHlsMedia(picture.url, streams), readHlsMedia(sound.url, streams)]);
  return downloadStreams({ ...common, video, audio, output: 'mp4' });
}
