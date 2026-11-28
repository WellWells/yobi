import { FlowUserError } from '../flow/userError';
import { fetchStoreFile } from '../stickerStore/storeFetch';
import type { FetchDeps } from '../stickerStore/storeFetch';
import { KAKAO_API_HOST, KAKAO_CDN_HOST, kakaoItemUrl, parseKakaoItem } from './item';
import type { KakaoItem } from './item';

/*
 * The network side of a Kakao pack: its JSON from the shop's API and each emoticon's picture from
 * the CDN, one request each (a pack has no archive). Every request goes only to its own host and
 * counts the bytes as they arrive.
 */

const ITEM_MAX_BYTES = 2_000_000;
/** No emoticon comes near this (the largest measured, an animated 360 px one, is under 400 KB). */
const PICTURE_MAX_BYTES = 10_000_000;
/** How many pictures are fetched at once. */
const DOWNLOAD_CONCURRENCY = 6;

function notFound(slug: string): FlowUserError {
  return new FlowUserError('flow.error.kakaoStickerNotFound', {}, `Kakao has no emoticon pack ${slug}`);
}

/** The pack by its slug. An unknown one answers 404, or with nothing to parse. */
export async function readKakaoItem(slug: string, deps: FetchDeps = {}): Promise<KakaoItem> {
  const body = await fetchStoreFile(kakaoItemUrl(slug), {
    ...deps, store: 'Kakao', hosts: [KAKAO_API_HOST], maxBytes: ITEM_MAX_BYTES, notFound: () => notFound(slug),
  });
  let json: unknown;
  try {
    json = JSON.parse(body.toString('utf-8'));
  } catch {
    throw notFound(slug);
  }
  return parseKakaoItem(slug, json);
}

/** Every emoticon's picture as the shop serves it, in the pack's order; one that fails fails them all. */
export function downloadKakaoPictures(item: KakaoItem, deps: FetchDeps = {}): Promise<Buffer[]> {
  return downloadAll(item.slug, item.pictures, deps);
}

/**
 * Every emoticon's still picture, in the pack's order (what an animated one looks like, for the
 * model that names its emoji); null for one the shop gives none of. One that fails fails them all.
 */
export async function downloadKakaoStills(item: KakaoItem, deps: FetchDeps = {}): Promise<Array<Buffer | null>> {
  const listed = item.stills.flatMap((url, index) => (url ? [{ url, index }] : []));
  const fetched = await downloadAll(item.slug, listed.map((entry) => entry.url), deps);
  const stills: Array<Buffer | null> = item.pictures.map(() => null);
  listed.forEach((entry, at) => { stills[entry.index] = fetched[at] ?? null; });
  return stills;
}

async function downloadAll(slug: string, urls: readonly string[], deps: FetchDeps): Promise<Buffer[]> {
  const pictures = new Array<Buffer>(urls.length);
  let next = 0;
  let failed = false;
  const lane = async (): Promise<void> => {
    while (!failed && next < urls.length) {
      const index = next++;
      deps.signal?.throwIfAborted();
      try {
        pictures[index] = await fetchStoreFile(urls[index] ?? '', {
          ...deps, store: 'Kakao', hosts: [KAKAO_CDN_HOST], maxBytes: PICTURE_MAX_BYTES, notFound: () => notFound(slug),
        });
      } catch (err) {
        // The other lanes take nothing more.
        failed = true;
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, urls.length) }, lane));
  return pictures;
}
