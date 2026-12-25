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

const PHOTO_MAX_BYTES = 10_000_000;
const PHOTO_MAX_SIDES = 10_000;
const PHOTO_MAX_RATIO = 20;
const SMALLER_LONG_SIDE = 2_560;
const DOWNLOAD_MAX_BYTES = 40_000_000;
const PHOTO_TIMEOUT_MS = 20_000;

const EXTENSIONS: Partial<Record<ImageFormat, string>> = { jpeg: '.jpg', png: '.png', webp: '.webp' };

interface Photo {
  bytes: Buffer;
  ext: string;
}

async function fetchPhoto(url: string, stop?: AbortSignal): Promise<Photo | null> {
  stop?.throwIfAborted();
  const limit = AbortSignal.timeout(PHOTO_TIMEOUT_MS);
  const res = await fetch(url, { redirect: 'error', signal: stop ? AbortSignal.any([stop, limit]) : limit });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  const bytes = await readCappedBody(res, DOWNLOAD_MAX_BYTES);
  const format = bytes ? sniffImageFormat(bytes) : null;
  const ext = format ? EXTENSIONS[format] : undefined;
  return bytes && ext ? { bytes, ext } : null;
}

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

async function fetchFitting(base: string, hd: boolean, stop?: AbortSignal): Promise<Photo | null> {
  let photo = await fetchPhoto(placePhotoUrl(base, hd ? 0 : MAPS_PHOTO_STANDARD_SIDE), stop);
  if (hd && photo && !fitsAsPhoto(photo.bytes)) photo = await fetchPhoto(placePhotoUrl(base, SMALLER_LONG_SIDE), stop);
  return photo && fitsAsPhoto(photo.bytes) ? photo : null;
}

async function keepPhoto(base: string, dir: string, hd: boolean, stop?: AbortSignal): Promise<string | null> {
  const key = hd ? base : placePhotoUrl(base, MAPS_PHOTO_STANDARD_SIDE);
  const stem = path.join(dir, `gmap-${createHash('sha256').update(key).digest('hex').slice(0, 24)}`);
  const kept = await existing(stem);
  if (kept) return kept;
  const photo = await fetchFitting(base, hd, stop);
  if (!photo) return null;
  const file = `${stem}${photo.ext}`;
  await fs.mkdir(dir, { recursive: true });
  await writeFileAtomic(file, photo.bytes).catch(async (err: unknown) => {
    if (!(await existing(stem))) throw err;
  });
  return file;
}

export interface PlacePhotoOptions {
  hd?: boolean;
  dir?: string;
  signal?: AbortSignal;
}

export async function downloadPlacePhotos(bases: readonly string[], options: PlacePhotoOptions = {}): Promise<string[]> {
  const { hd = false, dir = chatMediaDir(), signal } = options;
  const wanted = [...new Set(bases.map(placePhotoBase).filter((b): b is string => b !== null))].slice(0, PLACE_PHOTOS_MAX);
  if (wanted.length === 0) return [];
  const kept = await Promise.all(wanted.map((base) => keepPhoto(base, dir, hd, signal).catch((err: unknown) => {
    if (!signal?.aborted) sendLog(`⚠️ [Maps] Place photo not fetched: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  })));
  const files = kept.filter((file): file is string => file !== null);
  sendLog(`🗺️ ${files.length} of ${wanted.length} place photo(s) kept for the chat (${hd ? 'originals' : `${MAPS_PHOTO_STANDARD_SIDE} px`})`);
  void pruneChatMedia(CHAT_MEDIA_MAX_BYTES, dir).catch(() => {});
  return files;
}

export function startPlacePhotos(resolved: { placePhotos?: string[] }, signal?: AbortSignal): Promise<string[]> {
  if (!resolved.placePhotos?.length) return Promise.resolve([]);
  return downloadPlacePhotos(resolved.placePhotos, { hd: config.linkAnalysis?.mapsPhotosHd === true, signal });
}
