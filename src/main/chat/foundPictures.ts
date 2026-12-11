import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import { writeFileAtomic } from '../atomicWrite';
import { chatMediaDir, pruneChatMedia } from '../chatMedia';
import { sendLog } from '../helpers';
import { parseImageSize, sniffImageFormat } from '../imageSize';
import { fetchRawResponse } from '../pageLoader';
import type { ImageHit } from '../search/imageSearch';
import { userAgentForUrl } from '../userAgent';

const PICTURE_TIMEOUT_MS = 10_000;
const PICTURE_MAX_BYTES = 10_000_000;
const PHOTO_MAX_SIDES = 10_000;
const PHOTO_MAX_RATIO = 20;
const FETCH_CONCURRENCY = 4;

export interface FoundPicture {
  hit: ImageHit;
  file: string;
  thumbnail?: boolean;
}

export function photoExtension(bytes: Buffer): '.jpg' | '.png' | null {
  const format = sniffImageFormat(bytes);
  if (format !== 'jpeg' && format !== 'png') return null;
  const size = parseImageSize(bytes);
  if (size) {
    const { width, height } = size;
    if (width <= 0 || height <= 0) return null;
    if (width + height > PHOTO_MAX_SIDES || Math.max(width, height) / Math.min(width, height) > PHOTO_MAX_RATIO) return null;
  }
  return format === 'png' ? '.png' : '.jpg';
}

function timedSignal(outer: AbortSignal | undefined): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('picture fetch timed out')), PICTURE_TIMEOUT_MS);
  const onAbort = (): void => controller.abort(outer?.reason);
  outer?.addEventListener('abort', onAbort, { once: true });
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onAbort);
    },
  };
}

async function fetchPhoto(url: string, signal: AbortSignal | undefined): Promise<{ bytes: Buffer; ext: '.jpg' | '.png' } | null> {
  if (!url) return null;
  const timed = timedSignal(signal);
  try {
    const response = await fetchRawResponse(url, {
      headers: { 'User-Agent': userAgentForUrl(url), Accept: 'image/jpeg,image/png,image/*;q=0.8' },
      keepBytes: true,
      maxBytes: PICTURE_MAX_BYTES,
      signal: timed.signal,
    });
    const bytes = response.status < 400 ? response.bytes : undefined;
    if (!bytes || bytes.length === 0 || bytes.length > PICTURE_MAX_BYTES) return null;
    const ext = photoExtension(bytes);
    return ext ? { bytes, ext } : null;
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  } finally {
    timed.done();
  }
}

function pictureName(stamp: string, ext: string): string {
  return `found-${stamp}-${randomBytes(4).toString('hex')}${ext}`;
}

async function keepOne(hit: ImageHit, dir: string, stamp: string, signal: AbortSignal | undefined): Promise<FoundPicture | null> {
  const original = await fetchPhoto(hit.image, signal);
  const photo = original ?? await fetchPhoto(hit.thumbnail, signal);
  if (!photo) return null;
  const file = path.join(dir, pictureName(stamp, photo.ext));
  await writeFileAtomic(file, photo.bytes);
  return { hit, file, ...(original ? {} : { thumbnail: true }) };
}

export async function keepFoundPictures(
  hits: readonly ImageHit[],
  count: number,
  options: { skip?: ReadonlySet<string>; signal?: AbortSignal } = {},
): Promise<FoundPicture[]> {
  const queue = hits.filter((hit) => !options.skip?.has(hit.image));
  if (queue.length === 0 || count <= 0) return [];
  const dir = chatMediaDir();
  await fs.mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
  const kept: Array<{ order: number; picture: FoundPicture }> = [];
  let next = 0;
  let failed = 0;
  async function worker(): Promise<void> {
    while (kept.length < count && next < queue.length) {
      const order = next++;
      const picture = await keepOne(queue[order], dir, stamp, options.signal).catch((err: unknown) => {
        if (options.signal?.aborted) throw err;
        sendLog(`⚠️ [Image search] Picture not kept: ${err instanceof Error ? err.message : String(err)}`);
        return null;
      });
      if (picture) kept.push({ order, picture });
      else failed++;
    }
  }
  await Promise.all(Array.from({ length: Math.min(FETCH_CONCURRENCY, count) }, () => worker()));
  kept.sort((a, b) => a.order - b.order);
  const extra = kept.splice(count);
  await Promise.all(extra.map(({ picture }) => fs.rm(picture.file, { force: true })));
  if (failed > 0) sendLog(`🖼️ [Image search] ${failed} result(s) could not be fetched as photos`);
  void pruneChatMedia().catch(() => {});
  return kept.map(({ picture }) => picture);
}
