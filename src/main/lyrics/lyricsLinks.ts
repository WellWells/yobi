/**
 * The links a confirmed song is answered with. The lyrics link is a YouTube Music search: YouTube
 * Music shows the song's licensed lyrics (LyricFind / Musixmatch) in its Lyrics tab, so on a phone
 * it opens the app on them, and in Yobi the main window opens it in the lyrics window instead of the
 * system browser (lyricsViewer.ts) — the words are shown by YouTube Music's own page, never copied.
 *
 * Not Google's lyrics box: signed-out searches from Electron or Edge behind a shared exit address are sent to its CAPTCHA page.
 *
 * Kept free of imports: windows.ts reads it on the startup path.
 */

export const YOUTUBE_MUSIC_ORIGIN = 'https://music.youtube.com';

/** The lyrics window's session. In memory: nothing of it reaches the disk, so reset and backup have nothing to handle. */
export const LYRICS_VIEWER_PARTITION = 'lyrics-viewer';

export function lyricsLinks(song: { title: string; artist: string }): { lyrics: string; video: string } {
  const words = `${song.artist} ${song.title}`;
  return {
    lyrics: `${YOUTUBE_MUSIC_ORIGIN}/search?q=${encodeURIComponent(words)}`,
    video: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${words} lyrics`)}`,
  };
}

/** The search words of a YouTube Music search link, which Yobi opens in its lyrics window; otherwise null. */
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
