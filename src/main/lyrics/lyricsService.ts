/**
 * Finds which song the user means in LRCLIB (lrclib.net, an open lyrics database with a keyless
 * public API) and confirms it: title, artist, album, length, whether timed lyrics exist. The matched record supplies the words for the user's chat.
 *
 * LRCLIB's first hit is often another song (a cover, the same title by someone else, a different
 * title by the same artist), so every record is matched against the title and artist the model
 * passed, aliases included, with Traditional and Simplified Chinese folded together.
 */

export const LRCLIB_ORIGIN = 'https://lrclib.net';

/** One GET of LRCLIB's API: the status and body. */
export type LyricsFetch = (url: string, signal?: AbortSignal) => Promise<{ status: number; text: string }>;

/** Folds a name for comparison; `foldScript` maps Traditional and Simplified Chinese to one form. */
export type ScriptFold = (text: string) => string;

let toSimplified: Promise<ScriptFold> | null = null;

/** Traditional → Simplified, so both spellings of a Chinese title compare equal. */
export function foldScript(): Promise<ScriptFold> {
  toSimplified ??= import('opencc-js/t2cn').then(({ default: OpenCC }) => OpenCC.Converter({ from: 'tw', to: 'cn' }));
  return toSimplified;
}

/** One LRCLIB record. Both forms belong to this particular recording. */
export interface LyricsRecord {
  id: number;
  title: string;
  artist: string;
  album: string;
  /** Seconds; 0 when LRCLIB has none. */
  duration: number;
  instrumental: boolean;
  plainLyrics: string;
  syncedLyrics: string;
  /** Line-by-line timed lyrics exist. */
  synced: boolean;
}

/** Records that are the same song by the same artist, folded into one. */
export interface LyricsSong {
  title: string;
  artist: string;
  album: string;
  duration: number;
  instrumental: boolean;
  synced: boolean;
  record: LyricsRecord;
  /** How many LRCLIB records hold this song (albums, re-releases): more = surer. */
  versions: number;
}

export interface LyricsQuery {
  title: string;
  artist?: string;
  titleAliases?: readonly string[];
  artistAliases?: readonly string[];
}

export interface LyricsFind {
  /** The asked-for song: by that artist, or every artist's when no artist was given. */
  matches: LyricsSong[];
  /** Songs with the asked-for title by other artists (an artist was given and did not match). */
  otherArtists: LyricsSong[];
  /** Nothing matched: the titles LRCLIB answered with, to offer the user. */
  near: { title: string; artist: string }[];
  /** The artist matched only as a misspelling (one character off), so the model says it was corrected. */
  respelled: boolean;
}

/**
 * Requests per find: the title and artist fields, free text for the title and two aliases, and the
 * title alone. About 0.2 s each; the search stops at the first that finds the artist's song.
 */
const MAX_REQUESTS = 5;
const SONGS_MAX = 5;
const NEAR_MAX = 8;

export class LyricsError extends Error {
  override name = 'LyricsError';
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** LRCLIB's search answer. Not an array = null. */
export function parseLyricsSearch(body: string): LyricsRecord[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const records: LyricsRecord[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const title = text(row.trackName ?? row.name);
    const artist = text(row.artistName);
    if (typeof row.id !== 'number' || !title || !artist) continue;
    records.push({
      id: row.id,
      title,
      artist,
      album: text(row.albumName),
      duration: typeof row.duration === 'number' && Number.isFinite(row.duration) ? Math.round(row.duration) : 0,
      instrumental: row.instrumental === true,
      plainLyrics: text(row.plainLyrics),
      syncedLyrics: text(row.syncedLyrics),
      synced: text(row.syncedLyrics) !== '',
    });
  }
  return records;
}

/** Brackets and dashes after a title: "Hello (Live)", "Idol - Remix", full-width brackets too. */
const TITLE_EXTRA = /\s*(?:[(（[【［].*?[)）\]】］]|\s[-–—]\s.*)$/u;

export function makeFold(foldScript: ScriptFold): (value: string) => string {
  return (value) => foldScript(value.normalize('NFKC').toLowerCase()).replace(/[\s\p{P}\p{S}]/gu, '');
}

/** The title without what follows it in brackets or after a dash, for comparison. */
export function titleBase(title: string): string {
  let base = title;
  for (let i = 0; i < 3 && TITLE_EXTRA.test(base); i++) base = base.replace(TITLE_EXTRA, '');
  return base || title;
}

function mostCommon(values: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best = '';
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount || (count === bestCount && value.length < best.length)) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

function median(values: readonly number[]): number {
  const known = values.filter((value) => value > 0).sort((a, b) => a - b);
  return known.length === 0 ? 0 : known[Math.floor(known.length / 2)];
}

/** Records of one song and artist folded into one song, the most held song first. */
export function groupSongs(records: readonly LyricsRecord[], fold: (value: string) => string, titles: readonly string[] = []): LyricsSong[] {
  const groups = new Map<string, LyricsRecord[]>();
  for (const record of records) {
    const key = `${fold(titleBase(record.title))}\u0000${fold(record.artist)}`;
    groups.set(key, [...(groups.get(key) ?? []), record]);
  }
  // Stay on the requested edition; within it prefer a sung recording with words.
  // Never combine the lyrics and timestamps from two recordings.
  function score(row: LyricsRecord): number {
    return Number(titles.includes(fold(row.title))) * 8 + Number(!row.instrumental && Boolean(row.plainLyrics || row.syncedLyrics)) * 4
      + Number(Boolean(row.plainLyrics)) * 2 + Number(row.synced);
  }
  return [...groups.values()]
    .map((group) => ({
      title: mostCommon(group.map((r) => titleBase(r.title))),
      artist: mostCommon(group.map((r) => r.artist)),
      album: mostCommon(group.map((r) => r.album)),
      duration: median(group.map((r) => r.duration)),
      instrumental: group.every((r) => r.instrumental),
      synced: group.some((r) => r.synced),
      record: group.reduce((best, row) => score(row) > score(best) ? row : best),
      versions: group.length,
    }))
    .sort((a, b) => Number(a.instrumental) - Number(b.instrumental) || b.versions - a.versions);
}

/** The asked names, folded and deduplicated, blanks dropped. */
function foldedNames(names: readonly (string | undefined)[], fold: (value: string) => string): string[] {
  return [...new Set(names.map((name) => fold(name ?? '')).filter(Boolean))];
}

/** Sorts LRCLIB's records into the asked-for song, the same title by others, and the rest. */
/** Both at least three characters long and one substitution, insertion or deletion apart. */
export function oneEditApart(a: string, b: string): boolean {
  const left = Array.from(a);
  const right = Array.from(b);
  if (left.length < 3 || right.length < 3 || Math.abs(left.length - right.length) > 1) return false;
  let i = 0;
  while (i < left.length && i < right.length && left[i] === right[i]) i += 1;
  const rest = (x: string[], from: number): string => x.slice(from).join('');
  if (left.length === right.length) return rest(left, i + 1) === rest(right, i + 1);
  return left.length > right.length ? rest(left, i + 1) === rest(right, i) : rest(left, i) === rest(right, i + 1);
}

export function matchRecords(query: LyricsQuery, records: readonly LyricsRecord[], fold: (value: string) => string): LyricsFind {
  const titles = foldedNames([query.title, ...(query.titleAliases ?? [])], fold);
  const artists = foldedNames([query.artist, ...(query.artistAliases ?? [])], fold);
  const titleHit = (record: LyricsRecord): boolean => {
    const full = fold(record.title);
    const base = fold(titleBase(record.title));
    return titles.some((title) => title === full || title === base);
  };
  // "JENNIE" is "JENNIE & Dominic Fike" too; a one-letter name must be the whole name. One wrong
  // character in a name of three or more is a typo of it:
  // the title has matched too, so it is that song.
  const namedAs = (record: LyricsRecord): boolean => {
    const name = fold(record.artist);
    return artists.some((artist) => name === artist || (artist.length >= 2 && name.includes(artist)) || (name.length >= 2 && artist.includes(name)));
  };
  const respelledAs = (record: LyricsRecord): boolean => artists.some((artist) => oneEditApart(fold(record.artist), artist));
  const artistHit = (record: LyricsRecord): boolean => namedAs(record) || respelledAs(record);
  const sameTitle = records.filter(titleHit);
  const matches = artists.length === 0 ? sameTitle : sameTitle.filter(artistHit);
  const songs = groupSongs(matches, fold, titles);
  songs.sort((a, b) => Number(artists.includes(fold(b.artist))) - Number(artists.includes(fold(a.artist))));
  const otherArtists = artists.length === 0 ? [] : sameTitle.filter((record) => !artistHit(record));
  const near = matches.length > 0 || otherArtists.length > 0
    ? []
    : groupSongs(records, fold).slice(0, NEAR_MAX).map((song) => ({ title: song.title, artist: song.artist }));
  return {
    matches: songs.slice(0, SONGS_MAX),
    otherArtists: groupSongs(otherArtists, fold).slice(0, SONGS_MAX),
    near,
    respelled: artists.length > 0 && matches.length > 0 && !matches.some(namedAs),
  };
}

/**
 * The searches to try, in order: title + artist fields, then free text for each title. With an
 * artist the last one is the title alone: LRCLIB's artist filter answers nothing for an artist who
 * did not sing it, and the same title by others is what the user is then asked about.
 */
export function searchUrls(query: LyricsQuery): string[] {
  const artist = query.artist?.trim() ?? '';
  const url = (entries: Record<string, string>): string => `${LRCLIB_ORIGIN}/api/search?${new URLSearchParams(entries).toString()}`;
  const urls = [url(artist ? { track_name: query.title, artist_name: artist } : { track_name: query.title })];
  for (const title of [query.title, ...(query.titleAliases ?? [])]) {
    const words = [title.trim(), artist].filter(Boolean).join(' ');
    if (words) urls.push(url({ q: words }));
  }
  const unique = [...new Set(urls)];
  if (!artist) return unique.slice(0, MAX_REQUESTS);
  return [...unique.slice(0, MAX_REQUESTS - 1), url({ track_name: query.title })];
}

export interface LyricsService {
  find: (query: LyricsQuery, signal?: AbortSignal) => Promise<LyricsFind>;
}

export function createLyricsService(fetch: LyricsFetch, foldScript: () => Promise<ScriptFold>): LyricsService {
  return {
    async find(query, signal) {
      const fold = makeFold(await foldScript());
      const seen = new Map<number, LyricsRecord>();
      let answered = false;
      let lastStatus = 0;
      for (const url of searchUrls(query)) {
        signal?.throwIfAborted();
        const { status, text: body } = await fetch(url, signal);
        lastStatus = status;
        if (status === 429) break;
        if (status !== 200) continue;
        const records = parseLyricsSearch(body);
        if (!records) continue;
        answered = true;
        for (const record of records) seen.set(record.id, record);
        // The asked-for artist's song is found: the other searches would only add other songs. With no
        // artist every search runs: the first answers tribute acts and covers before the original.
        if (query.artist?.trim()) {
          const match = matchRecords(query, [...seen.values()], fold).matches[0];
          if (match?.instrumental || match?.record.plainLyrics || match?.record.syncedLyrics) break;
        }
      }
      if (!answered) throw new LyricsError(`LRCLIB is not answering right now (HTTP ${lastStatus})`);
      return matchRecords(query, [...seen.values()], fold);
    },
  };
}

/** One YouTube Music result, as read off the page. */
export interface MusicResult {
  href: string;
  title: string;
  artist?: string;
  audioTrack?: boolean;
  /** Text of the row the link sits in (title, artist, album): what the artist is matched against. */
  context: string;
}

/**
 * The result that is the song, from search words written as `<artist> <title>`: its title is in the
 * words and the rest of the words in its row. Else one whose title is in the words; else the first
 * (YouTube Music's top result), which is what its own search would play.
 */
export function pickMusicResult(query: string, results: readonly MusicResult[], fold: (value: string) => string): MusicResult | undefined {
  const words = fold(query);
  const titled = results.filter((result) => {
    const title = fold(result.title);
    const base = fold(titleBase(result.title));
    return (title.length >= 2 && words.includes(title)) || (base.length >= 2 && words.includes(base));
  });
  const byArtist = titled.filter((result) => {
    const rest = words.replace(fold(result.title), '').replace(fold(titleBase(result.title)), '');
    return rest === '' || fold(result.context).includes(rest);
  });
  return byArtist.find((result) => result.audioTrack) ?? byArtist[0] ?? titled[0] ?? results[0];
}
