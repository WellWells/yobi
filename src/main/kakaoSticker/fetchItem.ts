import { FlowUserError } from '../flow/userError';
import { fetchStoreFile } from '../stickerStore/storeFetch';
import type { FetchDeps } from '../stickerStore/storeFetch';
import { KAKAO_API_HOST, KAKAO_CDN_HOST, kakaoItemUrl, parseKakaoItem } from './item';
import type { KakaoItem } from './item';

const ITEM_MAX_BYTES = 2_000_000;
const PICTURE_MAX_BYTES = 10_000_000;
const DOWNLOAD_CONCURRENCY = 6;

function notFound(slug: string): FlowUserError {
  return new FlowUserError('flow.error.kakaoStickerNotFound', {}, `Kakao has no emoticon pack ${slug}`);
}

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

export function downloadKakaoPictures(item: KakaoItem, deps: FetchDeps = {}): Promise<Buffer[]> {
  return downloadAll(item.slug, item.pictures, deps);
}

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
        failed = true;
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, urls.length) }, lane));
  return pictures;
}
