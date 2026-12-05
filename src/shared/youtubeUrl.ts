const YOUTUBE_HOSTS = ['youtube.com', 'youtu.be', 'm.youtube.com', 'music.youtube.com'];

const VIDEO_ID = /^[\w-]{11}$/;

const PLAYLIST_PATHS = new Set(['/playlist', '/watch', '/embed/videoseries']);

const MIX_LIST_ID = /^RD(?:MM|AMVM)?([\w-]{11})$/;

function mixVideoId(parsed: URL): string | null {
  if (!PLAYLIST_PATHS.has(parsed.pathname.replace(/\/+$/, ''))) return null;
  return MIX_LIST_ID.exec(parsed.searchParams.get('list') ?? '')?.[1] ?? null;
}

export function extractYoutubeVideoId(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

  if (host === 'youtu.be') {
    const id = parsed.pathname.slice(1).split('/')[0];
    return VIDEO_ID.test(id) ? id : null;
  }

  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
    const vParam = parsed.searchParams.get('v');
    if (vParam && VIDEO_ID.test(vParam)) return vParam;
    const match = parsed.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/);
    if (match && match[1] !== 'videoseries') return match[1];
    return mixVideoId(parsed);
  }

  return null;
}

export function youtubeThumbnailUrl(url: string): string {
  const id = extractYoutubeVideoId(url);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
}

export function isYoutubeUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (!YOUTUBE_HOSTS.includes(host)) return false;
  return extractYoutubeVideoId(url) !== null;
}

export function strictYoutubeVideoId(text: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(text.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (!YOUTUBE_HOSTS.includes(host)) return null;
  return extractYoutubeVideoId(parsed.href);
}

const LIST_ID = /^[\w-]{2,64}$/;

export function strictYoutubeListId(text: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(text.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (!YOUTUBE_HOSTS.includes(host)) return null;
  const list = parsed.searchParams.get('list') ?? '';
  return LIST_ID.test(list) ? list : null;
}

export function strictYoutubePlaylistId(text: string): string | null {
  if (strictYoutubeVideoId(text)) return null;
  const list = strictYoutubeListId(text);
  if (!list) return null;
  const path = new URL(text.trim()).pathname.replace(/\/+$/, '') || '/';
  return PLAYLIST_PATHS.has(path) ? list : null;
}

export function youtubePlaylistUrl(listId: string): string {
  return `https://www.youtube.com/playlist?list=${listId}`;
}

export function isYoutubeMusicUrl(text: string): boolean {
  try {
    return new URL(text.trim()).hostname.toLowerCase() === 'music.youtube.com';
  } catch {
    return false;
  }
}

export function youtubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}
