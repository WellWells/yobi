import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { MAPS_PHOTO_STANDARD_SIDE } from '../shared/types';
import { writeFileAtomic } from './atomicWrite';
import { CHAT_MEDIA_MAX_BYTES, chatMediaDir, pruneChatMedia } from './chatMedia';
import { config } from './config';
import { sendLog } from './helpers';
import { parseImageSize, sniffImageFormat, type ImageFormat } from './imageSize';
import { PLACE_PHOTOS_MAX, placePhotoBase, placePhotoUrl } from './mapPlacePhotos';
import { readCappedBody } from './net/cappedBody';

/** Telegram's limits for a photo: 10 MB, width + height at most 10,000, sides at most 20:1. */
const PHOTO_MAX_BYTES = 10_000_000;
const PHOTO_MAX_SIDES = 10_000;
const PHOTO_MAX_RATIO = 20;
/** The copy asked for when the original upload is past those limits. */
const SMALLER_LONG_SIDE = 2_560;
const DOWNLOAD_MAX_BYTES = 40_000_000;
const PHOTO_TIMEOUT_MS = 20_000;

const EXTENSIONS: Partial<Record<ImageFormat, string>> = { jpeg: '.jpg', png: '.png', webp: '.webp' };

interface Photo {
  bytes: Buffer;
  ext: string;
}

async function fetchPhoto(url: string): Promise<Photo | null> {
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  const bytes = await readCappedBody(res, DOWNLOAD_MAX_BYTES);
  const format = bytes ? sniffImageFormat(bytes) : null;
  const ext = format ? EXTENSIONS[format] : undefined;
  return bytes && ext ? { bytes, ext } : null;
}

/** Whether Telegram takes it as a photo; a size the header does not declare is left to Telegram. */
export function fitsAsPhoto(bytes: Buffer): boolean {
  if (bytes.length > PHOTO_MAX_BYTES) return false;
  const size = parseImageSize(bytes);
  if (!size) return true;
  const { width, height } = size;
  return width + height <= PHOTO_MAX_SIDES && Math.max(width, height) <= PHOTO_MAX_RATIO * Math.max(1, Math.min(width, height));
}

async function existing(stem: string): Promise<string | null> {
  for (const ext of Object.values(EXTENSIONS)) {
    const file = `${stem}${ext}`;
    if (await fs.stat(file).then((s) => s.isFile() && s.size > 0, () => false)) return file;
  }
  return null;
}

/**
 * High quality: the original upload, or a smaller copy when the original is past Telegram's
 * limits. Otherwise the standard size, which is within them unless the sides are past 20:1.
 */
async function fetchFitting(base: string, hd: boolean): Promise<Photo | null> {
  let photo = await fetchPhoto(placePhotoUrl(base, hd ? 0 : MAPS_PHOTO_STANDARD_SIDE));
  if (hd && photo && !fitsAsPhoto(photo.bytes)) photo = await fetchPhoto(placePhotoUrl(base, SMALLER_LONG_SIDE));
  return photo && fitsAsPhoto(photo.bytes) ? photo : null;
}

/** One photo in `dir`, at the quality asked for; each quality is kept under its own name. */
async function keepPhoto(base: string, dir: string, hd: boolean): Promise<string | null> {
  const key = hd ? base : placePhotoUrl(base, MAPS_PHOTO_STANDARD_SIDE);
  const stem = path.join(dir, `gmap-${createHash('sha256').update(key).digest('hex').slice(0, 24)}`);
  const kept = await existing(stem);
  if (kept) return kept;
  const photo = await fetchFitting(base, hd);
  if (!photo) return null;
  const file = `${stem}${photo.ext}`;
  await fs.mkdir(dir, { recursive: true });
  // The same place asked about twice at once writes the same file twice; either copy will do.
  await writeFileAtomic(file, photo.bytes).catch(async (err: unknown) => {
    if (!(await existing(stem))) throw err;
  });
  return file;
}

export interface PlacePhotoOptions {
  /** The original uploads (Settings › Google Maps place photos › High quality); default off. */
  hd?: boolean;
  dir?: string;
}

/**
 * A place's photos (addresses from `placePhotosFromPreview`) saved in the chat's media folder, in
 * the order given; one that cannot be fetched is left out. Never rejects.
 */
export async function downloadPlacePhotos(bases: readonly string[], options: PlacePhotoOptions = {}): Promise<string[]> {
  const { hd = false, dir = chatMediaDir() } = options;
  const wanted = [...new Set(bases.map(placePhotoBase).filter((b): b is string => b !== null))].slice(0, PLACE_PHOTOS_MAX);
  if (wanted.length === 0) return [];
  const kept = await Promise.all(wanted.map((base) => keepPhoto(base, dir, hd).catch((err: unknown) => {
    sendLog(`⚠️ [Maps] Place photo not fetched: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  })));
  const files = kept.filter((file): file is string => file !== null);
  sendLog(`🗺️ ${files.length} of ${wanted.length} place photo(s) kept for the chat (${hd ? 'originals' : `${MAPS_PHOTO_STANDARD_SIDE} px`})`);
  void pruneChatMedia(CHAT_MEDIA_MAX_BYTES, dir).catch(() => {});
  return files;
}

/** The download of a bare Maps link's photos, started now so it runs while the model answers. */
export function startPlacePhotos(resolved: { placePhotos?: string[] }): Promise<string[]> {
  if (!resolved.placePhotos?.length) return Promise.resolve([]);
  return downloadPlacePhotos(resolved.placePhotos, { hd: config.linkAnalysis?.mapsPhotosHd === true });
}
