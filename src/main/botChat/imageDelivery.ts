import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { writeFileAtomic } from '../atomicWrite';
import { chatMediaDir, pruneChatMedia } from '../chatMedia';
import { ImageToolError, imageHeader } from '../convert/imageEncoder';
import { imageErrorText, prepareBotImage } from '../convert/imageTools';
import { mediaReferer } from '../flow/skills/mediaReferer';
import { FlowUserError } from '../flow/userError';
import { sniffImageFormat } from '../imageSize';
import { readCappedBody } from '../net/cappedBody';
import { guardedFetch } from '../net/ssrfGuard';

const MAX_BYTES = 20_000_000;
const FETCH_TIMEOUT_MS = 15_000;
const IMAGE_MIMES: Record<string, string> = {
  jfif: 'image/jpeg', ico: 'image/x-icon', svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  avif: 'image/avif', jxl: 'image/jxl', qoi: 'image/qoi', wp2: 'image/wp2', bmp: 'image/bmp',
  tif: 'image/tiff', tiff: 'image/tiff', heic: 'image/heic', heif: 'image/heif', apng: 'image/apng',
};

export function imageMime(file: string): string | undefined {
  const ext = path.extname(file.split(/[?#]/, 1)[0]).slice(1).toLowerCase();
  return Object.hasOwn(IMAGE_MIMES, ext) ? IMAGE_MIMES[ext] : undefined;
}

export async function remotePicture(url: string, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  try {
    const target = new URL(url);
    if (target.username || target.password) throw new Error('Unexpected credentials in a picture URL');
    const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
    const referer = mediaReferer(url);
    const response = await guardedFetch(target, {
      headers: { Accept: 'image/*', ...(referer ? { Referer: referer } : {}) },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`HTTP ${response.status}`);
    }
    const bytes = await readCappedBody(response, MAX_BYTES);
    if (!bytes) throw new Error('Oversized remote picture');
    const header = imageHeader(bytes);
    const format = sniffImageFormat(bytes) ?? (header.format === 'avif' ? 'avif' : null);
    if (!format) throw new Error('Unsupported remote picture');
    const dir = chatMediaDir();
    const hash = createHash('sha256').update(bytes).digest('hex');
    const file = path.join(dir, `bot-image-${hash}.${format === 'jpeg' ? 'jpg' : format}`);
    signal?.throwIfAborted();
    if (!await fs.stat(file).then((s) => s.isFile() && s.size === bytes.length, () => false)) {
      await fs.mkdir(dir, { recursive: true });
      await writeFileAtomic(file, bytes);
      void pruneChatMedia().catch(() => {});
    }
    return file;
  } catch (err) {
    signal?.throwIfAborted();
    throw new FlowUserError('flow.error.botRemotePicture', {}, `Could not download a picture for file delivery: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function outgoingFile(file: string, compression?: string, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const local = /^https?:\/\//i.test(file) ? await remotePicture(file, signal) : file;
  try {
    const output = await prepareBotImage(local, compression, signal);
    signal?.throwIfAborted();
    return output;
  } catch (error) {
    if (error instanceof ImageToolError) throw new Error(imageErrorText(error), { cause: error });
    throw error;
  }
}
