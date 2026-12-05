import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { isIP } from 'node:net';
import { sendLog } from '../../helpers';
import { sniffImageFormat } from '../../imageSize';
import { parseAttachmentList } from '../../attachmentGuard';
import { loadByokImages } from '../../providers/byokImages';
import type { ByokImage } from '../../providers/byokClient';
import { downloadTo } from './postMediaFetch';

export const OPTIONAL_IMAGES_MAX = 4;

const OPTIONAL_IMAGE_MAX_BYTES = 10 * 1024 * 1024;

const EXTENSIONS = { png: '.png', jpeg: '.jpg', webp: '.webp' } as const;

function fetchableImageUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) !== 0 || host === 'localhost' || !host.includes('.')) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export interface OptionalImages {
  dir: string;
  files: string[];
}

async function fetchOne(url: string, dir: string, index: number, signal?: AbortSignal): Promise<string | null> {
  const part = path.join(dir, `.image-${index}.part`);
  await downloadTo(url, part, OPTIONAL_IMAGE_MAX_BYTES, signal);
  const handle = await fs.open(part, 'r');
  const head = Buffer.alloc(16);
  try {
    await handle.read(head, 0, head.length, 0);
  } finally {
    await handle.close();
  }
  const format = sniffImageFormat(head);
  if (format === null || format === 'gif') {
    await fs.rm(part, { force: true });
    return null;
  }
  const file = path.join(dir, `image-${index + 1}${EXTENSIONS[format]}`);
  await fs.rename(part, file);
  return file;
}

export async function fetchOptionalImages(raw: string, signal?: AbortSignal): Promise<OptionalImages | null> {
  const urls = parseAttachmentList(raw)
    .map(fetchableImageUrl)
    .filter((url): url is string => url !== null)
    .slice(0, OPTIONAL_IMAGES_MAX);
  if (urls.length === 0) return null;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yobi-llm-images-'));
  const results = await Promise.allSettled(urls.map((url, index) => fetchOne(url, dir, index, signal)));
  if (signal?.aborted) {
    await removeOptionalImages(dir);
    signal.throwIfAborted();
  }
  const files: string[] = [];
  for (const [index, result] of results.entries()) {
    if (result.status === 'fulfilled' && result.value) {
      const file = result.value;
      files.push(await fs.realpath(file).catch(() => file));
      continue;
    }
    const why = result.status === 'rejected'
      ? (result.reason instanceof Error ? result.reason.message : String(result.reason))
      : 'not a PNG, JPEG or WebP picture';
    sendLog(`⚠️ [Flow] Picture ${index + 1} left out (${new URL(urls[index]).hostname}): ${why}`);
  }
  if (files.length === 0) {
    await removeOptionalImages(dir);
    return null;
  }
  sendLog(`🖼️ [Flow] ${files.length} picture(s) ready to send with the prompt`);
  return { dir, files };
}

export function withOptionalFiles(config: Record<string, string>, files: readonly string[]): Record<string, string> {
  if (files.length === 0) return config;
  let allowed: string[] = [];
  try {
    const parsed: unknown = JSON.parse(config.__attachmentAllowlist ?? '[]');
    if (Array.isArray(parsed)) allowed = parsed.filter((v): v is string => typeof v === 'string');
  } catch {}
  return {
    ...config,
    attachments: [...parseAttachmentList(config.attachments), ...files].join('\n'),
    __attachmentAllowlist: JSON.stringify([...allowed, ...files]),
  };
}

export async function byokImagesFor(
  attachments: readonly string[],
  required: readonly string[],
  sendsOptional: boolean,
  providerLabel: () => string,
): Promise<ByokImage[] | undefined> {
  if (attachments.length === 0) return undefined;
  try {
    return await loadByokImages(attachments);
  } catch (err) {
    if (!sendsOptional) throw err;
    sendLog(`⚠️ [Flow] ${providerLabel()} cannot use the pictures (${err instanceof Error ? err.message : String(err)}) — sending the prompt without them`);
    return required.length > 0 ? loadByokImages(required) : undefined;
  }
}

export async function removeOptionalImages(dir: string): Promise<void> {
  await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
}
