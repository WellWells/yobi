import { UPLOADABLE_EXTENSIONS } from './attachmentFormats';

export const TURN_MEDIA_SCHEME = 'yobi-media';

export type TurnMediaKind = 'image' | 'video' | 'audio';

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'jfif', 'png', 'webp', 'gif', 'avif', 'bmp', 'ico']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v']);
const AUDIO_EXTENSIONS = new Set(['mp3', 'm4a']);

const OPENABLE_TEXT_EXTENSIONS = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'log', 'json']);

const MIME_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
};

function extensionOf(filePath: string): string {
  const name = filePath.split(/[\\/]/).pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function turnMediaKind(filePath: string): TurnMediaKind | null {
  const extension = extensionOf(filePath);
  if (IMAGE_EXTENSIONS.has(extension)) return 'image';
  if (VIDEO_EXTENSIONS.has(extension)) return 'video';
  if (AUDIO_EXTENSIONS.has(extension)) return 'audio';
  return null;
}

export function turnMediaMimeType(filePath: string): string {
  return MIME_TYPES[extensionOf(filePath)] ?? 'application/octet-stream';
}

export function isLocalFilePath(filePath: string): boolean {
  if (filePath.includes('\0')) return false;
  if (/^[A-Za-z]:[\\/]/.test(filePath)) return !filePath.slice(2).includes(':');
  return /^\/(?![\\/])/.test(filePath);
}

export function turnFileOpens(filePath: string): boolean {
  if (!isLocalFilePath(filePath)) return false;
  const extension = extensionOf(filePath);
  return turnMediaKind(filePath) !== null
    || UPLOADABLE_EXTENSIONS.has(extension)
    || OPENABLE_TEXT_EXTENSIONS.has(extension);
}

export function turnMediaUrl(filePath: string): string {
  return `${TURN_MEDIA_SCHEME}://file/${encodeURIComponent(filePath)}`;
}

export function turnMediaPath(url: string): string | null {
  const prefix = `${TURN_MEDIA_SCHEME}://file/`;
  if (!url.startsWith(prefix)) return null;
  let filePath: string;
  try {
    filePath = decodeURIComponent(url.slice(prefix.length).split(/[?#]/)[0]);
  } catch {
    return null;
  }
  return isLocalFilePath(filePath) && turnMediaKind(filePath) ? filePath : null;
}
