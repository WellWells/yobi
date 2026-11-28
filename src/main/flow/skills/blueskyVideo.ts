import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { estimateBytes, isH264 } from '../../downloader/streamChoices';
import { hostAllowlist } from '../../downloader/streamFetch';
import { readHlsMedia, readHlsPlaylist } from '../../downloader/streamRead';
import { siteLabel } from '../../../shared/linkSites/rows';
import { TELEGRAM_UPLOAD_LIMIT_BYTES } from '../../../shared/ytdl';
import type { BlueskyVideo } from './blueskyMedia';
import { arr, obj, str } from './jsonPick';
import { stayOnHosts } from './siteFetch';
import type { XVideoVariant } from './xPosts';

/*
 * Where a Bluesky video's bytes are. The author's own server (PDS) keeps the original mp4, which
 * anyone may fetch: one file, no FFmpeg, an address Gemini can read. The site's HLS copy (360p and
 * 720p, segments to put together) is used when that server is not one of Bluesky's own, and beside
 * an mp4 over what a Telegram chat takes, which would send nothing.
 */

const DIRECTORY = 'plc.directory';
const stayOnDirectory = stayOnHosts('Bluesky', (host) => host === DIRECTORY);
/** Bluesky's own servers; anyone may run another, whose address is its owner's choosing. */
const SERVER = /^(?:[a-z0-9-]+\.)+host\.bsky\.network$/;
/** A segment's address on the first redirects to the second. */
const STREAM_HOSTS = ['video.bsky.app', 'video.cdn.bsky.app'];

/** The server that keeps the account's files, as the account directory names it; "" when it is none of Bluesky's. */
async function serverOf(did: string, signal: AbortSignal | undefined): Promise<string> {
  // A `did:web` account's document is on a host of its owner's choosing.
  if (!/^did:plc:[a-z2-7]{24}$/.test(did)) return '';
  const url = `https://${DIRECTORY}/${did}`;
  const { status, text } = await fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), Accept: 'application/json' },
    validateRedirectHost: stayOnDirectory,
    signal,
  });
  if (status !== 200) throw new Error(`the account directory answered HTTP ${status}`);
  const service = arr(obj(JSON.parse(text))?.service).map(obj).find((s) => /#atproto_pds$/.test(str(s?.id)));
  const endpoint = new URL(str(service?.serviceEndpoint));
  const plain = endpoint.protocol === 'https:' && !endpoint.port && !endpoint.username && !endpoint.password;
  return plain && SERVER.test(endpoint.hostname) ? endpoint.hostname : '';
}

async function originalFile(video: BlueskyVideo, signal: AbortSignal | undefined): Promise<XVideoVariant[]> {
  if (!video.cid || !video.mp4) return [];
  const server = await serverOf(video.did, signal);
  if (!server) return [];
  const query = new URLSearchParams({ did: video.did, cid: video.cid });
  return [{
    url: `https://${server}/xrpc/com.atproto.sync.getBlob?${query.toString()}`,
    bitrate: 0,
    width: video.media.width,
    height: video.media.height,
    ...(video.sizeBytes > 0 ? { sizeBytes: video.sizeBytes } : {}),
  }];
}

/** The site's HLS copy, best first, its sound inside each version. */
async function hlsVersions(video: BlueskyVideo, signal: AbortSignal | undefined): Promise<XVideoVariant[]> {
  if (!video.playlist) return [];
  const request = { isAllowedHost: hostAllowlist(STREAM_HOSTS), ...(signal ? { signal } : {}) };
  const { master } = await readHlsPlaylist(video.playlist, request);
  const renditions = (master?.variants ?? []).filter((v) => isH264(v.codecs)).sort((a, b) => b.bandwidth - a.bandwidth);
  return Promise.all(renditions.map(async (rendition) => {
    const plan = await readHlsMedia(rendition.url, request);
    video.media.durationMs = Math.round(plan.durationS * 1_000);
    const size = estimateBytes(rendition.averageBandwidth ?? rendition.bandwidth, plan.durationS);
    return {
      url: rendition.url,
      bitrate: rendition.bandwidth,
      width: rendition.width ?? video.media.width,
      height: rendition.height ?? video.media.height,
      ...(size !== null ? { sizeBytes: size } : {}),
      stream: { site: siteLabel('bluesky'), video: plan, hosts: STREAM_HOSTS },
    };
  }));
}

/** One of the two ways; none when it fails. A Stop is thrown on. */
async function versionsFrom(
  source: typeof originalFile,
  video: BlueskyVideo,
  signal: AbortSignal | undefined,
): Promise<XVideoVariant[]> {
  try {
    return await source(video, signal);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🦋 [Bluesky] Video ${source === originalFile ? 'file' : 'stream'} not found: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

/**
 * The video's versions: its original mp4, else the HLS copy; none when neither can be had, which
 * leaves the post without it. A Stop ends the read.
 */
export async function blueskyVideoVariants(video: BlueskyVideo, signal: AbortSignal | undefined): Promise<XVideoVariant[]> {
  const [original] = await versionsFrom(originalFile, video, signal);
  if (original && video.sizeBytes <= TELEGRAM_UPLOAD_LIMIT_BYTES) return [original];
  const copies = await versionsFrom(hlsVersions, video, signal);
  if (!original) return copies;
  const seconds = video.media.durationMs / 1_000;
  if (seconds <= 0) return [original];
  // The streams state their peak, over the original's average: the original stays the better one.
  const bitrate = Math.round((video.sizeBytes * 8) / seconds);
  return [{ ...original, bitrate }, ...copies.map((copy) => ({ ...copy, bitrate: Math.min(copy.bitrate, bitrate - 1) }))];
}
