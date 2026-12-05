import AdmZip from 'adm-zip';
import { FlowUserError } from '../flow/userError';
import { fetchStoreFile } from '../stickerStore/storeFetch';
import type { FetchDeps } from '../stickerStore/storeFetch';
import { EMOJI_META_URL, PACK_META_URL, packZipUrl, parseEmojiMeta, parsePackMeta } from './meta';
import type { PackKind, PackMeta, PackShop } from './meta';

export type { FetchDeps } from '../stickerStore/storeFetch';

export const PACK_ZIP_MAX_BYTES = 50_000_000;
const META_MAX_BYTES = 1_000_000;

const STICKER_CDN = ['stickershop.line-scdn.net'] as const;

export interface PackImage {
  stickerId: string;
  data: Buffer;
  still?: Buffer;
}

function notFound(id: string, shop: PackShop): FlowUserError {
  return new FlowUserError('flow.error.lineStickerNotFound', {}, `LINE has no ${shop} pack ${id}`);
}

function fetchCdnFile(id: string, shop: PackShop, url: string, maxBytes: number, deps: FetchDeps): Promise<Buffer> {
  return fetchStoreFile(url, { ...deps, store: 'LINE', hosts: STICKER_CDN, maxBytes, notFound: () => notFound(id, shop) });
}

async function readMetaJson(id: string, shop: PackShop, url: string, deps: FetchDeps): Promise<unknown> {
  const body = await fetchCdnFile(id, shop, url, META_MAX_BYTES, deps);
  try {
    return JSON.parse(body.toString('utf-8'));
  } catch {
    throw notFound(id, shop);
  }
}

export async function readPackMeta(id: string, deps: FetchDeps = {}): Promise<PackMeta> {
  return parsePackMeta(id, await readMetaJson(id, 'sticker', PACK_META_URL(id), deps));
}

export async function readEmojiMeta(id: string, deps: FetchDeps = {}): Promise<PackMeta> {
  return parseEmojiMeta(id, await readMetaJson(id, 'emoji', EMOJI_META_URL(id), deps));
}

export function entryNameFor(kind: PackKind, stickerId: string, shop: PackShop = 'sticker'): string {
  if (shop === 'emoji') return kind === 'static' ? `${stickerId}.png` : `${stickerId}_animation.png`;
  if (kind === 'animation') return `animation@2x/${stickerId}@2x.png`;
  return kind === 'popup' ? `popup/${stickerId}.png` : `${stickerId}@2x.png`;
}

export async function downloadPackImages(meta: PackMeta, deps: FetchDeps = {}): Promise<PackImage[]> {
  const body = await fetchCdnFile(meta.id, meta.shop, packZipUrl(meta), PACK_ZIP_MAX_BYTES, deps);
  const zip = new AdmZip(body);
  const images: PackImage[] = [];
  for (const stickerId of meta.stickerIds) {
    const entry = zip.getEntry(entryNameFor(meta.kind, stickerId, meta.shop));
    const data = entry && !entry.isDirectory ? entry.getData() : null;
    if (!data || data.length === 0) continue;
    const key = meta.shop === 'sticker' && meta.kind !== 'static' ? zip.getEntry(entryNameFor('static', stickerId)) : null;
    const still = key && !key.isDirectory ? key.getData() : null;
    images.push(still && still.length > 0 ? { stickerId, data, still } : { stickerId, data });
  }
  if (images.length === 0) throw new Error(`LINE sticker pack ${meta.id}: the download holds no stickers`);
  return images;
}
