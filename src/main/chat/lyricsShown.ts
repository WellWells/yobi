export interface LyricsSong {
  title: string;
  artist: string;
}

export interface LyricsVerdict {
  ruledOut: LyricsSong[];
  shownForArtist?: LyricsSong;
  askedTitles?: string[];
}

const LYRICS_TOOL = 'lyrics_find';

function fold(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

function songOf(value: unknown): LyricsSong | null {
  if (!value || typeof value !== 'object') return null;
  const { title, artist } = value as Record<string, unknown>;
  return typeof title === 'string' && typeof artist === 'string' && title && artist ? { title, artist } : null;
}

function parseObject(text: string): Record<string, unknown> | null {
  const body = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try {
    const value: unknown = JSON.parse(body);
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export function shownLyricsSong(result: string): LyricsSong | null {
  return songOf(parseObject(result));
}

export function lyricsVerdict(tool: string, config: Readonly<Record<string, string>>, observation: string): LyricsVerdict | null {
  if (!tool.endsWith(LYRICS_TOOL)) return null;
  const body = parseObject(observation);
  if (!body) return null;
  const others = Array.isArray(body.other_artists) ? body.other_artists : [];
  const ruledOut = others.map(songOf).filter((song): song is LyricsSong => song !== null);
  const args = parseObject(config.arguments ?? '') ?? config;
  const askedArtist = typeof args.artist === 'string' && args.artist.trim() !== '';
  const shown = askedArtist ? songOf(body) : null;
  const aliases = Array.isArray(args.title_aliases) ? args.title_aliases : [];
  const askedTitles = [args.title, ...aliases].filter((title): title is string => typeof title === 'string' && title.trim() !== '');
  return { ruledOut, ...(shown ? { shownForArtist: shown, askedTitles } : {}) };
}

export function withdraws(verdict: LyricsVerdict, earlier: LyricsSong): boolean {
  const sameTitle = (song: LyricsSong): boolean => fold(song.title) === fold(earlier.title);
  const sameSong = (song: LyricsSong): boolean => sameTitle(song) && fold(song.artist) === fold(earlier.artist);
  if (verdict.ruledOut.some(sameSong)) return true;
  const later = verdict.shownForArtist;
  const askedFor = (verdict.askedTitles ?? []).some((title) => fold(title) === fold(earlier.title));
  return later !== undefined && (sameTitle(later) || askedFor) && !sameSong(later);
}
