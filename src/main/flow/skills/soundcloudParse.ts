import { arr, num, obj, str } from './jsonPick';

export const SOUNDCLOUD_HOSTS = ['soundcloud.com', 'sndcdn.com', 'soundcloud.cloud'] as const;

const CLIENT_ID_RE = /client_id\s*:\s*"([0-9a-zA-Z]{32})"/;

export function scriptAssets(html: string): string[] {
  const urls: string[] = [];
  for (const match of html.matchAll(/<script[^>]+src="([^"]+)"/g)) {
    try {
      const url = new URL(match[1]);
      if (url.protocol === 'https:' && /(^|\.)sndcdn\.com$/i.test(url.hostname) && /\/assets\/[^/]+\.js$/i.test(url.pathname)) {
        urls.push(url.toString());
      }
    } catch {
    }
  }
  return urls;
}

export function findClientId(js: string): string | null {
  return CLIENT_ID_RE.exec(js)?.[1] ?? null;
}

export type SoundcloudPolicy = 'play' | 'preview' | 'blocked';

export interface SoundcloudStream {
  url: string;
  protocol: 'hls' | 'progressive';
  preset: string;
  kbps: number;
}

export interface SoundcloudTrack {
  id: string;
  title: string;
  artist: string;
  durationS: number;
  cover: string;
  permalink: string;
  policy: SoundcloudPolicy;
  trackAuthorization: string;
  stream: SoundcloudStream | null;
  encryptedOnly: boolean;
}

export type SoundcloudResolved = { kind: 'track'; track: SoundcloudTrack } | { kind: 'playlist' } | { kind: 'other' };

function policyOf(raw: string): SoundcloudPolicy {
  if (raw === 'SNIP') return 'preview';
  if (raw === 'BLOCK') return 'blocked';
  return 'play';
}

export function artworkUrl(raw: string): string {
  if (!raw.startsWith('https://')) return '';
  return raw.replace(/-(?:large|t\d+x\d+|crop|original)(\.\w+)(?=$|\?)/, '-t500x500$1');
}

function kbpsOf(preset: string, mime: string): number {
  const named = /_(\d+)k$/.exec(preset);
  if (named) return Number(named[1]);
  return mime.startsWith('audio/mpeg') ? 128 : 0;
}

function rank(stream: SoundcloudStream, mime: string): number {
  const aac = mime.startsWith('audio/mp4') || stream.preset.startsWith('aac_');
  if (stream.protocol === 'hls' && aac) return 3_000 + stream.kbps;
  if (stream.protocol === 'hls' && mime.startsWith('audio/mpeg')) return 2_000;
  if (stream.protocol === 'progressive' && mime.startsWith('audio/mpeg')) return 1_000;
  return -1;
}

export function pickStream(transcodings: readonly unknown[]): { stream: SoundcloudStream | null; encryptedOnly: boolean } {
  const ranked: Array<{ stream: SoundcloudStream; score: number }> = [];
  let encrypted = 0;
  let playable = 0;
  for (const item of transcodings) {
    const t = obj(item);
    const format = obj(t?.format);
    const protocol = str(format?.protocol);
    const preset = str(t?.preset);
    const mime = str(format?.mime_type);
    const url = str(t?.url);
    if (!t || t.snipped === true || !url.startsWith('https://') || preset.startsWith('abr_')) continue;
    if (protocol.includes('encrypted')) {
      encrypted += 1;
      continue;
    }
    if (protocol !== 'hls' && protocol !== 'progressive') continue;
    playable += 1;
    const stream: SoundcloudStream = { url, protocol, preset, kbps: kbpsOf(preset, mime) };
    const score = rank(stream, mime);
    if (score >= 0) ranked.push({ stream, score });
  }
  ranked.sort((a, b) => b.score - a.score);
  return { stream: ranked[0]?.stream ?? null, encryptedOnly: playable === 0 && encrypted > 0 };
}

export function parseResolved(json: unknown): SoundcloudResolved {
  const root = obj(json);
  const kind = str(root?.kind);
  if (kind === 'playlist' || kind === 'system-playlist') return { kind: 'playlist' };
  if (kind !== 'track' || !root) return { kind: 'other' };
  const user = obj(root.user);
  const { stream, encryptedOnly } = pickStream(arr(obj(root.media)?.transcodings));
  const id = num(root.id);
  return {
    kind: 'track',
    track: {
      id: id > 0 ? String(id) : str(root.urn),
      title: str(root.title).trim(),
      artist: str(user?.username).trim(),
      durationS: Math.round(num(root.duration) / 1000),
      cover: artworkUrl(str(root.artwork_url)) || artworkUrl(str(user?.avatar_url)),
      permalink: str(root.permalink_url),
      policy: policyOf(str(root.policy)),
      trackAuthorization: str(root.track_authorization),
      stream,
      encryptedOnly,
    },
  };
}

export function signedStreamUrl(json: unknown): string {
  const url = str(obj(json)?.url);
  return url.startsWith('https://') ? url : '';
}
