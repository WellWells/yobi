import { titleBase, type LyricsQuery, type MusicResult } from './lyricsService';

const NAMED_TOGETHER_MIN = 2;

function sameName(asked: string, found: string, fold: (value: string) => string): boolean {
  const want = fold(asked);
  const full = fold(found);
  const base = fold(titleBase(found));
  return full === want || base === want || full.includes(want) || (base.length >= 2 && want.includes(base));
}

export function pickRenamedSong(query: LyricsQuery, rows: readonly MusicResult[], fold: (value: string) => string): MusicResult | undefined {
  if (!query.artist || fold(query.title).length < 2) return undefined;
  const artists = [query.artist, ...(query.artistAliases ?? [])].map(fold).filter((artist) => artist.length > 0);
  const credited = rows.filter((row) => {
    const name = fold(row.artist ?? '');
    return name.length > 0 && artists.some((artist) => name === artist || (artist.length >= 2 && name.includes(artist)));
  });
  const song = credited.find((row) => row.audioTrack) ?? credited[0];
  return song && !sameName(query.title, song.title, fold) ? song : undefined;
}

export function namedTogether(asked: string, found: string, videoTitles: readonly string[], fold: (value: string) => string): boolean {
  const want = fold(asked);
  const names = [fold(found), fold(titleBase(found))].filter((name) => name.length >= 2);
  const both = videoTitles.filter((title) => {
    const words = fold(title);
    return words.includes(want) && names.some((name) => words.includes(name));
  });
  return both.length >= NAMED_TOGETHER_MIN;
}
