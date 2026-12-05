export const YOUTUBE_MUSIC_ORIGIN = 'https://music.youtube.com';

export const LYRICS_VIEWER_PARTITION = 'lyrics-viewer';

export function lyricsLinks(song: { title: string; artist: string }): { lyrics: string; video: string } {
  const words = `${song.artist} ${song.title}`;
  return {
    lyrics: `${YOUTUBE_MUSIC_ORIGIN}/search?q=${encodeURIComponent(words)}`,
    video: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${words} lyrics`)}`,
  };
}

export function lyricsViewerQuery(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.host !== 'music.youtube.com' || parsed.pathname !== '/search') return null;
  const query = parsed.searchParams.get('q')?.trim();
  return query ? query : null;
}
