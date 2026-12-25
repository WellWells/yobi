import * as path from 'node:path';
import { getLangCache, t } from '../../i18n';
import { destinationLimitBytes, isAccountLink, isStoryLink, pickVariant, variantBytes } from '../../../shared/xMedia';
import type { PostSource, SizedVariant, XMediaDestination, XMediaInput } from '../../../shared/xMedia';
import { ReadCache } from '../../downloader/readCache';
import { formatLimit, formatMegabytes, safeFolderName, safeVideoFileName } from '../../../shared/ytdl';
import { toIsoDate } from '../../../shared/flowScheduleCore';
import { ensureFaststart } from '../../downloader/faststart';
import { saveStream } from '../../saveStream';
import { fetchLimitFor } from '../../downloader/fetchLimits';
import { hostAllowlist, streamRequest } from '../../downloader/streamFetch';
import { FlowUserError } from '../userError';
import { downloadsFolder } from './fileOps';
import { mediaHeaders } from './mediaReferer';
import { POST_READ_TTL_MS, postFileStem, siteName } from './postReader';
import { diskFullError, fetchPostStream, PostOverLimitError } from './postStream';
import type { XMedia, XPost, XVideoVariant } from './xPosts';

const HEAD_TIMEOUT_MS = 10_000;
const STALL_TIMEOUT_MS = 30_000;

export function isLocked(variant: Pick<XVideoVariant, 'headers' | 'stream'>): boolean {
  return variant.headers !== undefined || variant.stream !== undefined;
}

const sizes = new ReadCache<number>(500);

async function sizeOf(variant: XVideoVariant, signal?: AbortSignal): Promise<number | null> {
  if (variant.sizeBytes !== undefined && variant.sizeBytes > 0) return variant.sizeBytes;
  const known = sizes.get(variant.url);
  if (known !== undefined) return known;
  const size = await headSize(variant, signal);
  if (size !== null) sizes.set(variant.url, size, POST_READ_TTL_MS);
  return size;
}

async function headSize(variant: XVideoVariant, signal?: AbortSignal): Promise<number | null> {
  try {
    const res = await fetch(variant.url, {
      method: 'HEAD',
      redirect: 'error',
      ...(variant.headers ? { headers: variant.headers } : {}),
      signal: AbortSignal.any([AbortSignal.timeout(HEAD_TIMEOUT_MS), ...(signal ? [signal] : [])]),
    });
    const length = Number(res.headers.get('content-length') ?? '');
    return res.ok && Number.isFinite(length) && length > 0 ? length : null;
  } catch {
    return null;
  }
}

export type SizedMediaVariant = SizedVariant & Pick<XVideoVariant, 'headers' | 'redirectHosts' | 'stream'>;

export async function sizedVariants(media: XMedia, signal?: AbortSignal): Promise<SizedMediaVariant[]> {
  return Promise.all(media.variants.map(async (v) => ({
    url: v.url,
    bitrate: v.bitrate,
    height: Math.min(v.width, v.height) || v.height,
    sizeBytes: await sizeOf(v, signal),
    ...(v.headers ? { headers: v.headers } : {}),
    ...(v.redirectHosts ? { redirectHosts: v.redirectHosts } : {}),
    ...(v.stream ? { stream: v.stream } : {}),
  })));
}

async function requestFile(url: string, how: Pick<XVideoVariant, 'headers' | 'redirectHosts'>, signal: AbortSignal): Promise<Response> {
  const sent = mediaHeaders(url, how.headers);
  if (!how.redirectHosts) return fetch(url, { redirect: 'error', ...sent, signal });
  const isAllowedHost = hostAllowlist([new URL(url).hostname, ...how.redirectHosts]);
  return (await streamRequest(url, { isAllowedHost, ...sent, signal })).response;
}

export async function downloadTo(
  url: string,
  file: string,
  limitBytes: number | null,
  signal: AbortSignal | undefined,
  how: Pick<XVideoVariant, 'headers' | 'redirectHosts'> = {},
): Promise<number> {
  const limit = await fetchLimitFor(path.dirname(file), limitBytes);
  const stall = new AbortController();
  let timer = setTimeout(() => stall.abort(), STALL_TIMEOUT_MS);
  let done = 0;
  try {
    const res = await requestFile(url, how, AbortSignal.any([stall.signal, ...(signal ? [signal] : [])]));
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const body = res.body as unknown as AsyncIterable<Uint8Array>;
    const counted = async function* (): AsyncGenerator<Uint8Array> {
      for await (const chunk of body) {
        clearTimeout(timer);
        timer = setTimeout(() => stall.abort(), STALL_TIMEOUT_MS);
        done += chunk.length;
        if (limit && done > limit.bytes) {
          if (limit.disk || limitBytes === null) throw diskFullError(new URL(url).hostname, `${done} bytes, over the ${limit.bytes} the disk can take`);
          throw new PostOverLimitError(limitBytes);
        }
        yield chunk;
      }
    };
    await saveStream(counted(), file);
  } finally {
    clearTimeout(timer);
  }
  return done;
}

export async function fetchVariantTo(
  variant: Pick<SizedMediaVariant, 'url' | 'headers' | 'redirectHosts' | 'stream'>,
  file: string,
  limitBytes: number | null,
  signal: AbortSignal | undefined,
): Promise<number> {
  if (variant.stream) return fetchPostStream(variant.stream, file, limitBytes, signal);
  const bytes = await downloadTo(variant.url, file, limitBytes, signal, variant);
  await ensureFaststart(file, signal);
  return bytes;
}

export async function chooseVariant(
  media: XMedia,
  destination: XMediaDestination,
  signal?: AbortSignal,
  chatLimitBytes?: number,
): Promise<SizedMediaVariant> {
  const variants = await sizedVariants(media, signal);
  const limit = destinationLimitBytes(destination, chatLimitBytes);
  const picked = pickVariant(variants, media.durationMs, limit);
  if (picked) return picked;
  const smallestVersion = [...variants].sort((a, b) => a.bitrate - b.bitrate || a.height - b.height).at(0);
  if (destination === 'preview' && smallestVersion) return smallestVersion;
  const smallest = variants.map((v) => variantBytes(v, media.durationMs)).filter((b): b is number => b !== null);
  const size = formatMegabytes(Math.min(...smallest));
  throw new FlowUserError(
    'flow.error.xMediaTooLarge',
    { size, limit: formatLimit(limit ?? 0) },
    `Even the smallest version of this video (${size}) is over the ${formatLimit(limit ?? 0)} this chat takes`,
  );
}

export function mediaSource(source: PostSource, post: Pick<XPost, 'id'>, index: number, what: string, url: string): string {
  let pathname = '';
  try {
    pathname = new URL(url).pathname;
  } catch {
  }
  return ['post', source, post.id, String(index), what, pathname].join('|');
}

export function mediaFileName(stem: string, index: number, count: number, ext: string): string {
  return safeVideoFileName(`${stem}${count > 1 ? `-${index + 1}` : ''}`, ext);
}

export function saveFolder(input: XMediaInput, post: XPost, count: number, folder: string | undefined): string {
  const base = downloadsFolder(folder);
  const account = isAccountLink(input);
  if (count < 2 || !(account || isStoryLink(input))) return base;
  const name = t(getLangCache(), account ? 'xMedia.profile.folder' : 'xMedia.story.folder', {
    name: post.name || post.author || siteName(input.source),
    date: toIsoDate(new Date()),
  });
  return path.join(base, safeFolderName(name, postFileStem(input.source, post)));
}
