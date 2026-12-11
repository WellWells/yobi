export const LRCLIB_ORIGIN = 'https://lrclib.net';

export type LyricsFetch = (url: string, signal?: AbortSignal) => Promise<{ status: number; text: string }>;

export type ScriptFold = (text: string) => string;

let toSimplified: Promise<ScriptFold> | null = null;

export function foldScript(): Promise<ScriptFold> {
  toSimplified ??= import('opencc-js/t2cn').then(({ default: OpenCC }) => OpenCC.Converter({ from: 'tw', to: 'cn' }));
  return toSimplified;
}

export interface LyricsRecord {
  id: number;
  title: string;
  artist: string;
  album: string;
  duration: number;
  instrumental: boolean;
  plainLyrics: string;
  syncedLyrics: string;
  synced: boolean;
}

export interface LyricsSong {
  title: string;
  artist: string;
  album: string;
  duration: number;
  instrumental: boolean;
  synced: boolean;
  record: LyricsRecord;
  versions: number;
}

export interface LyricsQuery {
  title: string;
  artist?: string;
  titleAliases?: readonly string[];
  artistAliases?: readonly string[];
}

export interface LyricsFind {
  matches: LyricsSong[];
  otherArtists: LyricsSong[];
  near: { title: string; artist: string }[];
  respelled: boolean;
}

const MAX_REQUESTS = 5;
const SONGS_MAX = 5;
const NEAR_MAX = 8;

export class LyricsError extends Error {
  override name = 'LyricsError';
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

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

const TITLE_EXTRA = /\s*(?:[(（[【［].*?[)）\]】］]|\s[-–—]\s.*)$/u;

export function makeFold(foldScript: ScriptFold): (value: string) => string {
  return (value) => foldScript(value.normalize('NFKC').toLowerCase()).replace(/[\s\p{P}\p{S}]/gu, '');
}

const TRAILING_BRACKET = /[(（[【［]([^()（）[\]【】［］]+)[)）\]】］]\s*$/u;

export function bracketedTitle(title: string): string {
  return TRAILING_BRACKET.exec(title)?.[1].trim() ?? '';
}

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

export function groupSongs(records: readonly LyricsRecord[], fold: (value: string) => string, titles: readonly string[] = []): LyricsSong[] {
  const groups = new Map<string, LyricsRecord[]>();
  for (const record of records) {
    const key = `${fold(titleBase(record.title))}\u0000${fold(record.artist)}`;
    groups.set(key, [...(groups.get(key) ?? []), record]);
  }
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

function foldedNames(names: readonly (string | undefined)[], fold: (value: string) => string): string[] {
  return [...new Set(names.map((name) => fold(name ?? '')).filter(Boolean))];
}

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
    const other = fold(bracketedTitle(record.title));
    return titles.some((title) => title === full || title === base || (other.length >= 2 && title === other));
  };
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

export interface MusicResult {
  href: string;
  title: string;
  artist?: string;
  audioTrack?: boolean;
  context: string;
}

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
