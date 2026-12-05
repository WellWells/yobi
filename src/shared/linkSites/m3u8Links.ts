export interface M3u8Link {
  url: string;
  id: string;
  name: string;
  host: string;
}

const GENERIC_NAMES = new Set(['index', 'master', 'playlist', 'prog_index', 'main', 'video', 'stream', 'manifest', 'chunklist', 'media']);

function hash53(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4_294_967_296 * (2_097_151 & h2) + (h1 >>> 0)).toString(36);
}

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function nameFrom(url: URL): string {
  const segments = url.pathname.split('/').filter(Boolean).map(decoded);
  const stem = (segments.at(-1) ?? '').replace(/\.m3u8$/i, '').trim();
  if (stem && !GENERIC_NAMES.has(stem.toLowerCase())) return stem;
  const folder = segments.at(-2)?.trim();
  return folder || stem || url.hostname;
}

export function parseM3u8Url(text: string): M3u8Link | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (!/\.m3u8$/i.test(url.pathname)) return null;
  url.hash = '';
  const href = url.toString();
  return { url: href, id: hash53(href), name: nameFrom(url), host: url.hostname.toLowerCase() };
}
