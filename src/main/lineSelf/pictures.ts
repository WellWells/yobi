import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fitLongEdge, parseImageSize, sniffImageFormat } from '../imageSize';
import { readCappedBody } from '../net/cappedBody';
import { guardedFetch } from '../net/ssrfGuard';
import { webpFileAsJpeg, type WebpDecoder } from '../webpJpeg';

export const LINE_PICTURE_MAX_BYTES = 10_000_000;
const MAX_PIXELS = 40_000_000;
const WEBP_MAX_EDGE = 1_920;
const JPEG_QUALITY = 88;
const FETCH_TIMEOUT_MS = 15_000;

export interface LinePhotoDeps {
  webpToJpeg: WebpDecoder;
  dir: () => string;
  write: (file: string, bytes: Buffer) => Promise<void>;
  onLog: (message: string) => void;
  onKept?: () => void;
}

export interface LinePictureDeps extends LinePhotoDeps {
  fetchBytes: (url: string) => Promise<Buffer | null>;
}

async function isKept(file: string): Promise<boolean> {
  return fs.stat(file).then((s) => s.isFile() && s.size > 0, () => false);
}

export function webpTargetSize(width: number, height: number): [number, number] {
  return fitLongEdge(width, height, WEBP_MAX_EDGE);
}

export async function linePictureFile(url: string, deps: LinePictureDeps): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return '';
  }
  if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) return '';
  const stem = path.join(deps.dir(), `line-picture-${createHash('sha256').update(parsed.href).digest('hex').slice(0, 16)}`);
  for (const ext of ['.jpg', '.png']) {
    if (await isKept(`${stem}${ext}`)) return `${stem}${ext}`;
  }
  try {
    const raw = await deps.fetchBytes(parsed.href);
    if (!raw) {
      deps.onLog(`[lineSelf] the picture ${parsed.host} sent is over ${LINE_PICTURE_MAX_BYTES / 1_000_000} MB — sending its link`);
      return '';
    }
    const format = sniffImageFormat(raw);
    const size = parseImageSize(raw);
    if (!format || !size || size.width <= 0 || size.height <= 0 || size.width * size.height > MAX_PIXELS) {
      deps.onLog(`[lineSelf] ${parsed.host} did not send a picture LINE can show (${format ?? 'unknown'}) — sending its link`);
      return '';
    }
    let file: string;
    let bytes = raw;
    if (format === 'jpeg') file = `${stem}.jpg`;
    else if (format === 'png') file = `${stem}.png`;
    else if (format === 'webp') {
      bytes = await deps.webpToJpeg(raw, ...webpTargetSize(size.width, size.height), JPEG_QUALITY);
      file = `${stem}.jpg`;
    } else {
      deps.onLog(`[lineSelf] ${parsed.host} sent a ${format}, which LINE does not send as a photo — sending its link`);
      return '';
    }
    await fs.mkdir(deps.dir(), { recursive: true });
    await deps.write(file, bytes);
    deps.onKept?.();
    return file;
  } catch (err: unknown) {
    deps.onLog(`[lineSelf] could not make a photo of the picture at ${parsed.host}: ${err instanceof Error ? err.message : String(err)} — sending its link`);
    return '';
  }
}

export async function linePhotoFile(file: string, deps: LinePhotoDeps): Promise<string> {
  try {
    const jpeg = await webpFileAsJpeg(file, deps.webpToJpeg, WEBP_MAX_EDGE, JPEG_QUALITY);
    if (!jpeg) return file;
    const kept = path.join(deps.dir(), `line-photo-${createHash('sha256').update(jpeg).digest('hex').slice(0, 16)}.jpg`);
    if (await isKept(kept)) return kept;
    await fs.mkdir(deps.dir(), { recursive: true });
    await deps.write(kept, jpeg);
    deps.onKept?.();
    return kept;
  } catch (err: unknown) {
    deps.onLog(`[lineSelf] could not make ${path.basename(file)} a JPEG (${err instanceof Error ? err.message : String(err)}); sending the file as it is`);
    return file;
  }
}

export async function fetchPictureBytes(url: string): Promise<Buffer | null> {
  const res = await guardedFetch(url, {
    headers: { Accept: 'image/jpeg,image/png,image/webp;q=0.9,image/*;q=0.8' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`HTTP ${res.status}`);
  }
  return readCappedBody(res, LINE_PICTURE_MAX_BYTES);
}

async function appPhotoDeps(onLog: (message: string) => void): Promise<LinePhotoDeps> {
  const [{ chatMediaDir, pruneChatMedia }, { webpAsJpeg }, { writeFileAtomic }] = await Promise.all([
    import('../chatMedia'),
    import('../line/lineImageCodec'),
    import('../atomicWrite'),
  ]);
  return {
    webpToJpeg: webpAsJpeg,
    dir: chatMediaDir,
    write: writeFileAtomic,
    onLog,
    onKept: () => void pruneChatMedia().catch(() => {}),
  };
}

export async function appLinePictureFile(url: string, onLog: (message: string) => void): Promise<string> {
  return linePictureFile(url, { ...(await appPhotoDeps(onLog)), fetchBytes: fetchPictureBytes });
}

export async function appLinePhotoFile(file: string, onLog: (message: string) => void): Promise<string> {
  return linePhotoFile(file, await appPhotoDeps(onLog));
}
