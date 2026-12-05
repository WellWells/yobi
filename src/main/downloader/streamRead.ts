import { parseDashManifest } from './dashManifest';
import type { DashManifest } from './dashManifest';
import { isHlsMaster, parseHlsMaster, parseHlsMedia } from './hlsPlaylist';
import type { HlsMaster, HlsMediaPlaylist } from './hlsPlaylist';
import { fetchStreamText } from './streamFetch';
import type { StreamRequestOptions } from './streamFetch';
import { StreamFormatError } from './streamTypes';

export type HlsPlaylist = { master: HlsMaster; media?: never } | { media: HlsMediaPlaylist; master?: never };

export async function readHlsPlaylist(url: string, options: StreamRequestOptions): Promise<HlsPlaylist> {
  const { text, finalUrl } = await fetchStreamText(url, options);
  return isHlsMaster(text) ? { master: parseHlsMaster(text, finalUrl) } : { media: parseHlsMedia(text, finalUrl) };
}

export async function readHlsMedia(url: string, options: StreamRequestOptions): Promise<HlsMediaPlaylist> {
  const { text, finalUrl } = await fetchStreamText(url, options);
  const media = parseHlsMedia(text, finalUrl);
  if (media.live) throw new StreamFormatError('The playlist is live', true);
  return media;
}

export async function readDashManifest(url: string, options: StreamRequestOptions): Promise<DashManifest> {
  const { text, finalUrl } = await fetchStreamText(url, options);
  return parseDashManifest(text, finalUrl);
}
