import { decodeHtmlEntities } from '../../htmlEntities';
import { parseNetflixUrl } from '../../../shared/linkSites/netflixLinks';
import { arr, num, obj, str } from './jsonPick';
import type { SubtitleCue } from './srt';

export interface NetflixTextTrack {
  id: string;
  language: string;
  name: string;
  closedCaptions: boolean;
  rank: number;
  files: string[];
}

export interface NetflixManifest {
  movieId: string;
  durationS: number;
  tracks: NetflixTextTrack[];
}

const TEXT_FORMATS = ['imsc1.1', 'dfxp-ls-sdh', 'simplesdh'] as const;

const FILE_HOST = /(^|\.)nflxvideo\.net$/i;

export function textFileUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return '';
  }
  return url.protocol === 'https:' && !url.username && !url.password && FILE_HOST.test(url.hostname) ? url.href : '';
}

function trackFiles(downloadables: unknown): string[] {
  const formats = obj(downloadables);
  for (const format of TEXT_FORMATS) {
    const file = obj(formats?.[format]);
    if (!file || file.isImage === true) continue;
    const urls = arr(file.urls).map((entry) => textFileUrl(str(obj(entry)?.url))).filter(Boolean);
    if (urls.length > 0) return urls;
  }
  return [];
}

export function readManifest(result: unknown): NetflixManifest | null {
  const root = obj(result);
  if (!root || !Array.isArray(root.textTracks)) return null;
  const tracks: NetflixTextTrack[] = [];
  for (const raw of arr(root.textTracks).map(obj)) {
    if (!raw || raw.isNoneTrack === true || raw.isForcedNarrative === true) continue;
    const id = str(raw.id);
    const language = str(raw.language);
    if (!id || !language) continue;
    tracks.push({
      id,
      language,
      name: str(raw.languageDescription) || language,
      closedCaptions: str(raw.rawTrackType).toLowerCase() === 'closedcaptions',
      rank: typeof raw.rank === 'number' ? raw.rank : Number.MAX_SAFE_INTEGER,
      files: trackFiles(raw.downloadables),
    });
  }
  tracks.sort((a, b) => a.rank - b.rank);
  return { movieId: String(root.movieId ?? ''), durationS: Math.round(num(root.duration) / 1_000), tracks };
}

export function trackTag(track: Pick<NetflixTextTrack, 'language' | 'closedCaptions'>): string {
  return track.closedCaptions ? `${track.language}-sdh` : track.language;
}

export function trackLabel(track: Pick<NetflixTextTrack, 'name' | 'closedCaptions'>): string {
  return track.closedCaptions ? `${track.name} [CC]` : track.name;
}

function primary(tag: string): string {
  return tag.toLowerCase().split('-')[0] ?? '';
}

export function trackByTag(tracks: readonly NetflixTextTrack[], tag: string): NetflixTextTrack | null {
  const wanted = tag.trim().toLowerCase();
  if (!wanted) return null;
  const exact = tracks.find((track) => trackTag(track).toLowerCase() === wanted);
  if (exact) return exact;
  if (wanted.includes('-')) return null;
  const sameLanguage = tracks.filter((track) => primary(track.language) === wanted);
  return sameLanguage.find((track) => !track.closedCaptions) ?? sameLanguage[0] ?? null;
}

function netflixTag(appLanguage: string): string {
  const lower = appLanguage.toLowerCase();
  if (/^zh-(?:tw|hk|mo|hant)/.test(lower)) return 'zh-hant';
  if (/^zh\b/.test(lower)) return 'zh-hans';
  return lower;
}

export function readableTracks(tracks: readonly NetflixTextTrack[]): NetflixTextTrack[] {
  return tracks.filter((track) => track.files.length > 0);
}

export function defaultTrack(tracks: readonly NetflixTextTrack[], appLanguage: string, currentId = ''): NetflixTextTrack | null {
  const tag = netflixTag(appLanguage);
  return trackByTag(tracks, tag)
    ?? trackByTag(tracks, primary(tag))
    ?? (currentId ? tracks.find((track) => track.id === currentId) : undefined)
    ?? tracks.find((track) => !track.closedCaptions)
    ?? tracks[0]
    ?? null;
}

function ttmlTime(raw: string, tickRate: number): number {
  const value = raw.trim();
  const ticks = /^(\d+)t$/.exec(value);
  if (ticks) return (Number(ticks[1]) / tickRate) * 1_000;
  const clock = /^(\d+):(\d{2}):(\d{2})(?:[.,](\d+))?$/.exec(value);
  if (clock) {
    const fraction = clock[4] ? Number(`0.${clock[4]}`) : 0;
    return ((Number(clock[1]) * 60 + Number(clock[2])) * 60 + Number(clock[3]) + fraction) * 1_000;
  }
  const seconds = /^(\d+(?:\.\d+)?)s$/.exec(value);
  return seconds ? Number(seconds[1]) * 1_000 : Number.NaN;
}

function attribute(tag: string, name: string): string {
  return new RegExp(String.raw`(?:^|\s)${name}\s*=\s*"([^"]*)"`).exec(tag)?.[1] ?? '';
}

function ttmlText(inner: string): string {
  return decodeHtmlEntities(inner.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''));
}

export function cuesFromTtml(xml: string): SubtitleCue[] {
  const root = /<tt\b[^>]*>/i.exec(xml)?.[0] ?? '';
  const rate = Number(attribute(root, 'ttp:tickRate'));
  const tickRate = Number.isFinite(rate) && rate > 0 ? rate : 10_000_000;
  const cues: SubtitleCue[] = [];
  for (const found of xml.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)) {
    const startMs = ttmlTime(attribute(found[1], 'begin'), tickRate);
    const endMs = ttmlTime(attribute(found[1], 'end'), tickRate);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
    cues.push({ startMs: Math.round(startMs), endMs: Math.round(endMs), text: ttmlText(found[2]) });
  }
  return cues;
}

export function cuesText(cues: readonly SubtitleCue[]): string {
  const lines = [...cues]
    .sort((a, b) => a.startMs - b.startMs)
    .map((cue) => cue.text.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return lines.filter((line, index) => line !== lines[index - 1]).join('\n');
}

export interface NetflixTitle {
  title: string;
  movieId: string;
  durationS: number;
  cover: string;
}

const IMAGE_HOST = /(^|\.)(?:nflxso\.net|nflximg\.net|nflximg\.com|nflxext\.com)$/i;

function widestImage(list: unknown): string {
  const images = arr(list).map(obj).filter((image) => image !== undefined)
    .sort((a, b) => num(b?.w) - num(a?.w));
  for (const image of images) {
    try {
      const url = new URL(str(image?.url));
      if (url.protocol === 'https:' && IMAGE_HOST.test(url.hostname)) return url.href;
    } catch {
    }
  }
  return '';
}

export function readTitle(metadata: unknown, playing = ''): NetflixTitle | null {
  const video = obj(obj(metadata)?.video);
  const name = str(video?.title);
  if (!video || !name) return null;
  const cover = widestImage(video.storyart) || widestImage(video.artwork) || widestImage(video.boxart);
  const seasons = arr(video.seasons).map(obj);
  if (seasons.length === 0) {
    return { title: name, movieId: String(video.id ?? ''), durationS: num(video.runtime), cover };
  }
  const wanted = playing || String(video.currentEpisode ?? '');
  for (const season of seasons) {
    for (const episode of arr(season?.episodes).map(obj)) {
      const id = String(episode?.episodeId ?? episode?.id ?? '');
      if (!episode || !id || id !== wanted) continue;
      const place = `S${num(season?.seq)}E${num(episode.seq)}`;
      return {
        title: [name, place, str(episode.title)].filter(Boolean).join(' '),
        movieId: id,
        durationS: num(episode.runtime),
        cover: widestImage(episode.stills) || cover,
      };
    }
  }
  return { title: name, movieId: wanted, durationS: 0, cover };
}

export interface NetflixEpisode {
  id: string;
  seq: number;
  title: string;
  durationS: number;
}

export interface NetflixSeries {
  name: string;
  seasons: Array<{ title: string; episodes: NetflixEpisode[] }>;
  at: { season: number; episode: number } | null;
}

export interface NetflixCatalogue {
  id: string;
  name: string;
  synopsis: string;
  film: boolean;
  seasons: Array<{ seq: number; title: string; year: number; episodes: Array<NetflixEpisode & { synopsis: string }> }>;
}

export function readCatalogue(metadata: unknown): NetflixCatalogue | null {
  const video = obj(obj(metadata)?.video);
  const name = str(video?.title);
  if (!video || !name) return null;
  const seasons = arr(video.seasons).map(obj).flatMap((season, index) => {
    const episodes = arr(season?.episodes).map(obj).flatMap((episode) => {
      const id = String(episode?.episodeId ?? episode?.id ?? '');
      return episode && /^\d+$/.test(id)
        ? [{ id, seq: num(episode.seq), title: str(episode.title), durationS: num(episode.runtime), synopsis: str(episode.synopsis) }]
        : [];
    });
    const seq = num(season?.seq) || index + 1;
    const title = str(season?.title) || str(season?.shortName) || `S${seq}`;
    return episodes.length > 0 ? [{ seq, title, year: num(season?.year), episodes }] : [];
  });
  return { id: String(video.id ?? ''), name, synopsis: str(video.synopsis), film: video.type !== 'show' && seasons.length === 0, seasons };
}

export function readSeries(metadata: unknown, playing = ''): NetflixSeries | null {
  const catalogue = readCatalogue(metadata);
  if (!catalogue || catalogue.seasons.length === 0) return null;
  const seasons = catalogue.seasons.map((season) => ({
    title: season.title,
    episodes: season.episodes.map(({ synopsis: _synopsis, ...episode }): NetflixEpisode => episode),
  }));
  const wanted = playing || String(obj(obj(metadata)?.video)?.currentEpisode ?? '');
  const season = seasons.findIndex((s) => s.episodes.some((e) => e.id === wanted));
  const at = season < 0 ? null : { season, episode: seasons[season].episodes.findIndex((e) => e.id === wanted) };
  return { name: catalogue.name, seasons, at };
}

export interface NetflixSearchResult {
  id: string;
  title: string;
}

export function readSearchResults(cards: unknown): NetflixSearchResult[] {
  const seen = new Set<string>();
  return arr(cards).map(obj).flatMap((card): NetflixSearchResult[] => {
    const title = str(card?.title).replace(/\s+/g, ' ').trim();
    let link: string;
    try {
      link = new URL(str(card?.href), 'https://www.netflix.com/').href;
    } catch {
      return [];
    }
    const id = parseNetflixUrl(link)?.id ?? '';
    if (!id || !title || seen.has(id)) return [];
    seen.add(id);
    return [{ id, title }];
  });
}
