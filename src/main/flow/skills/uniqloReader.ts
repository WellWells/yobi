import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { productLabels, type ProductLabels } from '../../products/productCard';
import { userAgentForUrl } from '../../userAgent';
import { parseFastRetailingUrl, storeHost, storeName, type UniqloLink } from '../../../shared/linkSites/uniqloLinks';
import { FlowUserError } from '../userError';
import type { PostLink, SiteReadOptions } from './postReader';
import { stayOnHosts } from './siteFetch';
import { uniqloProduct, uniqloResult, uniqloReviews } from './uniqloPosts';
import { twPageText, twProduct, twProductOf, twReviews, twStoreUrl, twTextPages } from './uniqloTwPosts';
import type { XRead } from './xReader';
import type { XPost, XThread } from './xPosts';

const REVIEWS_PER_PAGE = 20;
const REVIEW_PAGES = 2;
const JSON_HEADERS = { Accept: 'application/json' } as const;
const TW_NO_PRODUCT = 'PD_PRODUCT_01';

function twApiHost(link: UniqloLink): string {
  return storeHost(link).replace(/^www\./, 'd.');
}

function hostsOf(link: UniqloLink): (host: string) => void {
  return stayOnHosts(link.brand, (host) => host === storeHost(link) || host === twApiHost(link));
}

interface Answer {
  status: number;
  value: unknown;
  text: string;
}

type ProductRead = XRead<XThread> & { noStock?: boolean };

async function request(link: UniqloLink, url: string, signal: AbortSignal | undefined, post?: unknown): Promise<Answer> {
  const { status, text } = await fetchRawResponse(url, {
    headers: { ...JSON_HEADERS, 'User-Agent': userAgentForUrl(url) },
    validateRedirectHost: hostsOf(link),
    ...(post ? { post: { contentType: 'application/json; charset=utf-8', body: JSON.stringify(post) } } : {}),
    signal,
  });
  if (status !== 200) return { status, value: null, text: '' };
  try {
    return { status, value: JSON.parse(text) as unknown, text };
  } catch {
    return { status, value: null, text };
  }
}

async function optional<T>(what: string, link: UniqloLink, read: () => Promise<T>, signal: AbortSignal | undefined): Promise<T | undefined> {
  try {
    return await read();
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`👕 [${link.brand}] ${link.id}: ${what} not read (${err instanceof Error ? err.message : String(err)})`);
    return undefined;
  }
}

function uniqueReviews(reviews: readonly XPost[]): XPost[] {
  const seen = new Set<string>();
  return reviews.filter((review) => !seen.has(review.id) && Boolean(seen.add(review.id)));
}

function globalBase(link: UniqloLink): string {
  return `https://${storeHost(link)}/${link.region}/api/commerce/v5/${link.language}/products/${link.product}`;
}

async function readGlobal(link: UniqloLink, comments: boolean, signal: AbortSignal | undefined, labels: ProductLabels): Promise<ProductRead> {
  const base = `${globalBase(link)}/price-groups/${link.priceGroup}`;
  const reviewUrl = (page: number): string => `${globalBase(link)}/reviews?limit=${REVIEWS_PER_PAGE}&offset=${page * REVIEWS_PER_PAGE}&sort=submission_time&httpFailure=true`;
  const [details, l2s, reviewPages] = await Promise.all([
    request(link, `${base}/details?httpFailure=true`, signal),
    optional('stock', link, () => request(link, `${base}/l2s?withPrices=true&withStocks=true&httpFailure=true`, signal), signal),
    comments
      ? optional('reviews', link, () => Promise.all(Array.from({ length: REVIEW_PAGES }, (_, page) => request(link, reviewUrl(page), signal))), signal)
      : Promise.resolve([]),
  ]);
  if (details.status !== 200) return { status: details.status, value: null };
  const product = uniqloResult(details.value);
  const name = typeof product?.name === 'string' ? product.name.trim() : '';
  const reviews = uniqueReviews((reviewPages ?? []).flatMap((page) => uniqloReviews(page.value, link, name)));
  const thread = product ? uniqloProduct(product, uniqloResult(l2s?.value), link, labels, reviews) : null;
  return { status: 200, value: thread, noStock: !l2s?.value };
}

async function readTaiwan(link: UniqloLink, comments: boolean, signal: AbortSignal | undefined, labels: ProductLabels): Promise<ProductRead> {
  const api = `https://${twApiHost(link)}/tw/p`;
  const detail = await request(link, `${api}/product/detail?productCode=${link.product}&distribution=EXPRESS&type=DETAIL`, signal);
  if (detail.status !== 200) return { status: detail.status, value: null };
  if ((detail.value as { msgCode?: unknown } | null)?.msgCode === TW_NO_PRODUCT) return { status: 404, value: null };
  const product = twProductOf(detail.value);
  if (!product) return { status: 200, value: null };
  const pages = twTextPages(product);
  const page = (path: string): Promise<string | undefined> => {
    const url = twStoreUrl(link, path);
    return url ? optional('text', link, () => request(link, url, signal).then((answer) => twPageText(answer.text)), signal) : Promise.resolve(undefined);
  };
  const reviewPage = (number: number): Promise<Answer> =>
    request(link, `${api}/review/comment/guest/list`, signal, { page: number, productCode: link.product, pageSize: REVIEWS_PER_PAGE, orderBy: 'createDate' });
  const [instruction, materialCare, reviewPages] = await Promise.all([
    page(pages.instruction),
    page(pages.materialCare),
    comments
      ? optional('reviews', link, () => Promise.all(Array.from({ length: REVIEW_PAGES }, (_, index) => reviewPage(index + 1))), signal)
      : Promise.resolve([]),
  ]);
  const name = String((product.spuInfo as { summary?: { name?: unknown } } | undefined)?.summary?.name ?? '').trim();
  const reviews = uniqueReviews((reviewPages ?? []).flatMap((answer) => twReviews(answer.value, link, name)));
  return { status: 200, value: twProduct(product, link, labels, { instruction, materialCare }, reviews) };
}

export async function readUniqloThread(
  { url }: Pick<PostLink, 'url'>,
  { comments, signal }: Pick<SiteReadOptions, 'comments' | 'signal'>,
  labels: ProductLabels = productLabels(),
): Promise<XRead<XThread>> {
  const link = parseFastRetailingUrl(url);
  if (!link) return { status: 400, value: null };
  const read = await (link.system === 'tw' ? readTaiwan : readGlobal)(link, comments, signal, labels);
  const tag = `👕 [${link.brand}] ${link.id}`;
  if (read.status !== 200) {
    sendLog(`${tag} not shown (HTTP ${read.status})`);
    return { status: read.status, value: null };
  }
  if (!read.value) {
    sendLog(`${tag}: the API answered no product the reader knows (the store may have changed it)`);
    return { status: 200, value: null };
  }
  const { focal, replies } = read.value;
  sendLog(`${tag} Read — ${focal.media.length} picture(s), ${replies.length} review(s)${read.noStock ? ', no stock' : ''}`);
  return { status: 200, value: read.value };
}

export function uniqloNotFound(link: Pick<PostLink, 'url'>): FlowUserError {
  const parsed = parseFastRetailingUrl(link.url);
  const store = parsed ? storeName(parsed) : 'UNIQLO';
  return new FlowUserError('flow.error.uniqloNotFound', { store, url: link.url }, `${store}: no such product (HTTP 404): ${link.url}`);
}
