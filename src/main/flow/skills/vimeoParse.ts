import { arr, num, obj, str } from './jsonPick';

export interface VimeoTextTrack {
  language: string;
  label: string;
  url: string;
  auto: boolean;
  default: boolean;
}

export interface VimeoProgressive {
  url: string;
  width: number;
  height: number;
  fps: number;
}

export interface VimeoConfig {
  title: string;
  channel: string;
  durationS: number;
  cover: string;
  hlsUrl: string;
  progressive: VimeoProgressive[];
  textTracks: VimeoTextTrack[];
  drm: boolean;
  live: 'live' | 'upcoming' | null;
  refreshUrl: string;
}

const CONFIG_MARKER = /window\.playerConfig\s*=\s*/;

function objectAt(text: string, start: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
    } else if (c === '{') {
      depth += 1;
    } else if (c === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

export function playerConfigJson(html: string): unknown {
  const marker = CONFIG_MARKER.exec(html);
  if (!marker) return null;
  const start = marker.index + marker[0].length;
  if (html[start] !== '{') return null;
  const json = objectAt(html, start);
  if (!json) return null;
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}

function httpsUrl(raw: string, base?: string): string {
  if (!raw) return '';
  try {
    const url = base ? new URL(raw, base) : new URL(raw);
    return url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

function hlsUrlOf(files: Record<string, unknown> | undefined): string {
  const hls = obj(files?.hls);
  const cdns = obj(hls?.cdns);
  if (!cdns) return '';
  const preferred = obj(cdns[str(hls?.default_cdn)]);
  const cdn = preferred ?? Object.values(cdns).map(obj).find(Boolean);
  return httpsUrl(str(cdn?.avc_url) || str(cdn?.url));
}

function progressiveOf(files: Record<string, unknown> | undefined): VimeoProgressive[] {
  return arr(files?.progressive).map(obj).flatMap((file) => {
    const url = httpsUrl(str(file?.url));
    if (!file || !url || str(file.mime) !== 'video/mp4') return [];
    return [{ url, width: num(file.width), height: num(file.height), fps: num(file.fps) }];
  });
}

function isAutoTrack(track: Record<string, unknown>): boolean {
  return /\b(?:ai|auto|automatic|machine)/i.test(str(track.provenance));
}

function textTracksOf(request: Record<string, unknown> | undefined): VimeoTextTrack[] {
  return arr(request?.text_tracks).map(obj).flatMap((track) => {
    const url = httpsUrl(str(track?.url), 'https://player.vimeo.com/');
    if (!track || !url) return [];
    return [{
      language: str(track.lang),
      label: str(track.label),
      url,
      auto: isAutoTrack(track),
      default: track.default === true,
    }];
  });
}

function liveOf(video: Record<string, unknown> | undefined): VimeoConfig['live'] {
  const status = str(obj(video?.live_event)?.status);
  if (status === 'started') return 'live';
  if (status === 'pending' || status === 'unstarted') return 'upcoming';
  return null;
}

export function readPlayerConfig(config: unknown): VimeoConfig | null {
  const root = obj(config);
  const video = obj(root?.video);
  const request = obj(root?.request);
  if (!video || !request) return null;
  const files = obj(request.files);
  const drm = request.drm !== undefined && request.drm !== null && request.drm !== false;
  return {
    title: str(video.title).trim(),
    channel: str(obj(video.owner)?.name).trim(),
    durationS: Math.max(0, Math.round(num(video.duration))),
    cover: httpsUrl(str(video.thumbnail_url)),
    hlsUrl: hlsUrlOf(files),
    progressive: progressiveOf(files),
    textTracks: textTracksOf(request),
    drm,
    live: liveOf(video),
    refreshUrl: httpsUrl(str(request.config_refresh_url)),
  };
}

export type VimeoPageFailure =
  | 'embedOnly'
  | 'unavailable'
  | 'notFound'
  | 'challenge'
  | 'other';

export function pageFailure(status: number, html: string): VimeoPageFailure {
  if (status === 404 || /name:\s*'NotFoundError'/.test(html)) return 'notFound';
  if (status === 403 && /name:\s*'PrivacyError'/.test(html)) return 'unavailable';
  if (status === 401 || status === 429 || (status === 403 && /turnstile/i.test(html))) return 'challenge';
  return 'other';
}

export function vimeoOembedUrl(id: string): string {
  return `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(`https://vimeo.com/${id}`)}`;
}

export function isEmbedOnlyOembed(text: string): boolean {
  try {
    return (JSON.parse(text) as { domain_status_code?: unknown }).domain_status_code === 403;
  } catch {
    return false;
  }
}

export function pickTextTrack(tracks: readonly VimeoTextTrack[]): VimeoTextTrack | null {
  return tracks.find((t) => t.default && !t.auto)
    ?? tracks.find((t) => !t.auto)
    ?? tracks.find((t) => t.default)
    ?? tracks[0]
    ?? null;
}
