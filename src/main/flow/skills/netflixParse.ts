import { decodeHtmlEntities } from '../../htmlEntities';
import { parseNetflixUrl } from '../../../shared/linkSites/netflixLinks';
import { arr, num, obj, str } from './jsonPick';
import type { SubtitleCue } from './srt';

/*
 * What Netflix's own player is told about a title, read without the network: the subtitle tracks
 * in the manifest its player receives, a track's timed-text file (TTML), and the title's details
 * from the site's metadata answer. Only structure is read — keys, ids, language tags — never a
 * sentence the site translates.
 */

/** One subtitle track of a title. */
export interface NetflixTextTrack {
  /** The player's own id of the track: how the track the player shows is recognised. */
  id: string;
  /** Netflix's BCP 47 tag: `en`, `zh-Hant`, `pt-BR`. */
  language: string;
  /** The language as Netflix names it for this account; falls back to the tag. */
  name: string;
  /** Closed captions: the words with the sounds described, for the hard of hearing. */
  closedCaptions: boolean;
  /** Netflix's own order of the tracks for this account (lower first). */
  rank: number;
  /**
   * Where the track's text file is, each an https address on Netflix's file servers. Empty for a
   * track the player was not given: the manifest names every track and carries the files of
   * only a few.
   */
  files: string[];
}

/** The manifest's text tracks and what else of it the read uses. */
export interface NetflixManifest {
  /** The film or episode the manifest is for. */
  movieId: string;
  durationS: number;
  tracks: NetflixTextTrack[];
}

/** The timed-text formats that are text (TTML), best first. `nflx-cmisc` is pictures of the words: never read. */
const TEXT_FORMATS = ['imsc1.1', 'dfxp-ls-sdh', 'simplesdh'] as const;

const FILE_HOST = /(^|\.)nflxvideo\.net$/i;

/** A track's file address as given, when it is https on Netflix's file servers; "" otherwise. */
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

/**
 * The player's manifest (`result` of its manifest answer) as the read needs it: the tracks a
 * person can choose — not the "off" entry, nor the forced narratives (the few lines shown when no
 * subtitles are on) — in Netflix's own order.
 */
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

/** The tag a track is asked for by: its language, with `-sdh` for closed captions (`en-sdh`). */
export function trackTag(track: Pick<NetflixTextTrack, 'language' | 'closedCaptions'>): string {
  return track.closedCaptions ? `${track.language}-sdh` : track.language;
}

/** The track's name on a menu: Netflix's own, closed captions marked `[CC]`. */
export function trackLabel(track: Pick<NetflixTextTrack, 'name' | 'closedCaptions'>): string {
  return track.closedCaptions ? `${track.name} [CC]` : track.name;
}

function primary(tag: string): string {
  return tag.toLowerCase().split('-')[0] ?? '';
}

/**
 * The track a tag names: the same tag in any case (`zh-hant`, `en-sdh`), else — for a tag that is
 * a language alone (`zh`, `pt`) — the first track of that language, plain subtitles before closed
 * captions. Null when the title has none.
 */
export function trackByTag(tracks: readonly NetflixTextTrack[], tag: string): NetflixTextTrack | null {
  const wanted = tag.trim().toLowerCase();
  if (!wanted) return null;
  const exact = tracks.find((track) => trackTag(track).toLowerCase() === wanted);
  if (exact) return exact;
  if (wanted.includes('-')) return null;
  const sameLanguage = tracks.filter((track) => primary(track.language) === wanted);
  return sameLanguage.find((track) => !track.closedCaptions) ?? sameLanguage[0] ?? null;
}

/** The script Netflix writes a Chinese app language in: its tags are `zh-Hant` and `zh-Hans`. */
function netflixTag(appLanguage: string): string {
  const lower = appLanguage.toLowerCase();
  if (/^zh-(?:tw|hk|mo|hant)/.test(lower)) return 'zh-hant';
  if (/^zh\b/.test(lower)) return 'zh-hans';
  return lower;
}

/**
 * The tracks Yobi can read: those whose files Netflix already handed the player. Yobi never asks
 * the player for another track (Netflix's settings are never changed, no track is ever switched),
 * so a language without files is not offered.
 */
export function readableTracks(tracks: readonly NetflixTextTrack[]): NetflixTextTrack[] {
  return tracks.filter((track) => track.files.length > 0);
}

/**
 * The track read when none is named (a summary, the plain subtitles word): the app's language —
 * the whole tag, then the language alone — else the track the player itself shows (`currentId`,
 * Netflix's choice for the account), else the first in Netflix's own order. Plain subtitles before
 * closed captions each time.
 */
export function defaultTrack(tracks: readonly NetflixTextTrack[], appLanguage: string, currentId = ''): NetflixTextTrack | null {
  const tag = netflixTag(appLanguage);
  return trackByTag(tracks, tag)
    ?? trackByTag(tracks, primary(tag))
    ?? (currentId ? tracks.find((track) => track.id === currentId) : undefined)
    ?? tracks.find((track) => !track.closedCaptions)
    ?? tracks[0]
    ?? null;
}

/** A TTML time in ms: ticks (`173333334t`, against the file's tick rate), a clock (`00:01:02.500`), or seconds (`62.5s`). */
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

/** A paragraph's words: a `<br/>` is a new line, every other tag is dropped, entities are read. */
function ttmlText(inner: string): string {
  return decodeHtmlEntities(inner.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''));
}

/**
 * A Netflix timed-text file (TTML, the `imsc1.1` profile): one cue per `<p>`, timed by its `begin`
 * and `end`. Paragraphs shown together (two speakers, a sign above the dialogue) come as cues
 * starting together, which the .srt writer joins. A file that is no TTML gives no cue.
 */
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

/** The cues as plain text for a summary: one line per cue in time order, a line held across cues kept once. */
export function cuesText(cues: readonly SubtitleCue[]): string {
  const lines = [...cues]
    .sort((a, b) => a.startMs - b.startMs)
    .map((cue) => cue.text.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return lines.filter((line, index) => line !== lines[index - 1]).join('\n');
}

/** A title as the menu names it. */
export interface NetflixTitle {
  /** The film's name, or `Series S1E2 Episode name` for an episode. */
  title: string;
  /** The film or episode that plays: a series' link plays the episode the account is on. */
  movieId: string;
  durationS: number;
  /** An https picture on Netflix's image servers; "" when there is none. */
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
      // Not an address: the next one.
    }
  }
  return '';
}

/**
 * The site's metadata answer for a title id (`video`): a film as it is; a series as the episode
 * `playing` names — the manifest's own id when the player has one, else the episode the account
 * is on (`currentEpisode`). Null when the answer holds no title.
 */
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

/** One episode of a series as the episode menus list it. */
export interface NetflixEpisode {
  /** The episode's own title id: its link is `netflixWatchUrl(id)`. */
  id: string;
  seq: number;
  title: string;
  durationS: number;
}

/** A series' seasons and episodes in Netflix's order, and where the episode read sits in them. */
export interface NetflixSeries {
  name: string;
  /** Each season by Netflix's own name for it ("Season 1"); a season without episodes is left out. */
  seasons: Array<{ title: string; episodes: NetflixEpisode[] }>;
  /** Indexes into `seasons` and its `episodes`; null when the list does not hold the episode read. */
  at: { season: number; episode: number } | null;
}

/**
 * Every season and episode of the series the metadata answer is for, and where `playing` (else
 * the episode the account is on, `currentEpisode`) sits in them. Null for a film, a series listing
 * no episode, or an answer without a title. An episode without an id has no link and is left out.
 */
export function readSeries(metadata: unknown, playing = ''): NetflixSeries | null {
  const video = obj(obj(metadata)?.video);
  const name = str(video?.title);
  if (!video || !name) return null;
  const seasons = arr(video.seasons).map(obj).flatMap((season, index) => {
    const episodes = arr(season?.episodes).map(obj).flatMap((episode): NetflixEpisode[] => {
      const id = String(episode?.episodeId ?? episode?.id ?? '');
      return episode && /^\d+$/.test(id)
        ? [{ id, seq: num(episode.seq), title: str(episode.title), durationS: num(episode.runtime) }]
        : [];
    });
    const title = str(season?.title) || str(season?.shortName) || `S${num(season?.seq) || index + 1}`;
    return episodes.length > 0 ? [{ title, episodes }] : [];
  });
  if (seasons.length === 0) return null;
  const wanted = playing || String(video.currentEpisode ?? '');
  const season = seasons.findIndex((s) => s.episodes.some((e) => e.id === wanted));
  const at = season < 0 ? null : { season, episode: seasons[season].episodes.findIndex((e) => e.id === wanted) };
  return { name, seasons, at };
}

/** One title Netflix's search page lists for the account. */
export interface NetflixSearchResult {
  /** The title's number: a film, or a series (Netflix plays the episode the account is on). */
  id: string;
  /** The title as Netflix names it for the account. */
  title: string;
}

/**
 * The search page's cards as its page script handed them over — each card's own link (`href`, the
 * search page with the title's `jbv`) and its name — in Netflix's order, a title listed once. A
 * card whose link names no title, or that has no name, is left out.
 */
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
