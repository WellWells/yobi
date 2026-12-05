import { arr, num, obj, str } from './jsonPick';
import type { Json } from './jsonPick';
import { httpsCover } from './bilibiliParse';

export interface SubtitleTrack {
  lan: string;
  name: string;
  ai: boolean;
  url: string;
}

export interface SubtitleList {
  signedIn: boolean | null;
  tracks: SubtitleTrack[];
  withheld?: true;
}

export function playerInfoUrl(bvid: string, cid: number): string {
  return `https://api.bilibili.com/x/player/v2?bvid=${bvid}&cid=${cid}`;
}

export const PLAYER_LIST_PATH = '/x/player/wbi/v2';

const FILE_HOST = /(^|\.)hdslb\.com$/i;

export function subtitleFileUrl(raw: string): string {
  const url = httpsCover(raw);
  if (!url) return '';
  try {
    return FILE_HOST.test(new URL(url).hostname) ? url : '';
  } catch {
    return '';
  }
}

export function readSubtitleList(answer: unknown): SubtitleList {
  const root = obj(answer);
  if (root?.code !== 0) return { signedIn: null, tracks: [] };
  const data = obj(root.data);
  const tracks: SubtitleTrack[] = [];
  let withheld = false;
  for (const raw of arr(obj(data?.subtitle)?.subtitles).map(obj)) {
    if (!raw) continue;
    const address = str(raw.subtitle_url);
    const url = subtitleFileUrl(address);
    const lan = str(raw.lan);
    if (lan && !address) withheld = true;
    if (!url || !lan) continue;
    tracks.push({ lan, name: str(raw.lan_doc) || lan, ai: lan.startsWith('ai-') || num(raw.type) === 1, url });
  }
  return { signedIn: num(data?.login_mid) > 0, tracks, ...(withheld ? { withheld: true as const } : {}) };
}

export interface SubtitleOwner {
  aid: number;
  cid: number;
}

export function ownListRequest(asked: readonly string[], video: SubtitleOwner): string | null {
  for (const address of asked) {
    let url: URL;
    try {
      url = new URL(address);
    } catch {
      continue;
    }
    if (url.protocol !== 'https:' || url.host !== 'api.bilibili.com' || url.username || url.password) continue;
    if (url.pathname !== PLAYER_LIST_PATH) continue;
    if (url.searchParams.get('aid') === String(video.aid) && url.searchParams.get('cid') === String(video.cid)) return address;
  }
  return null;
}

export function trackOwner(track: SubtitleTrack, video: SubtitleOwner): 'match' | 'other' | 'unknown' {
  if (!(video.aid > 0) || !(video.cid > 0)) return 'unknown';
  let path: string;
  try {
    path = new URL(track.url).pathname;
  } catch {
    return 'unknown';
  }
  if (!path.includes('/ai_subtitle/')) return 'unknown';
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.startsWith(`${video.aid}${video.cid}`) ? 'match' : 'other';
}

export function tracksOfVideo(
  tracks: readonly SubtitleTrack[],
  video: SubtitleOwner,
  fromPlayer = true,
): { own: SubtitleTrack[]; foreign: SubtitleTrack[] } {
  const owners = tracks.map((track) => trackOwner(track, video));
  const trustsUnknown = fromPlayer || owners.includes('match');
  const own: SubtitleTrack[] = [];
  const foreign: SubtitleTrack[] = [];
  tracks.forEach((track, index) => {
    const mine = owners[index] === 'match' || (owners[index] === 'unknown' && trustsUnknown);
    (mine ? own : foreign).push(track);
  });
  return { own, foreign };
}

function isChinese(track: SubtitleTrack): boolean {
  return /^(ai-)?zh\b/i.test(track.lan);
}

export function pickSubtitle(tracks: readonly SubtitleTrack[]): SubtitleTrack | null {
  return tracks.find((t) => !t.ai && isChinese(t))
    ?? tracks.find((t) => t.ai && isChinese(t))
    ?? tracks.find((t) => !t.ai)
    ?? tracks[0]
    ?? null;
}

export function subtitleText(file: unknown): string {
  const lines = arr(obj(file)?.body)
    .map(obj)
    .filter((line): line is Json => line !== undefined)
    .sort((a, b) => num(a.from) - num(b.from))
    .map((line) => str(line.content).replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return lines.filter((line, index) => line !== lines[index - 1]).join('\n');
}
