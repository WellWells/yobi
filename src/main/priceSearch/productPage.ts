import { load } from 'cheerio';
import type { PageOption, PageStock } from '../../shared/pricePage';
import { dropTrackingParams } from '../../shared/trackingParams';
import { PrivateAddressRefusedError } from '../net/publicWebScope';
import { sentToSignIn } from '../net/signInPage';
import { isVerificationWall } from '../net/verificationWall';
import {
  amountOf, isNode, metaOf, nameOf, offersOf, productName, soleProduct, stockState, stringOf, type JsonNode,
} from '../pageRead/readers/product';
import { momo, costco, pchome } from './stores/api';
import { yahoo } from './stores/pages';
import { expectOk } from './storeResponse';
import type { StoreReader } from './types';

export interface ProductPage {
  store: string;
  title: string;
  id: string;
  address: string;
  stock: PageStock;
  options: PageOption[];
}

export interface PageAnswer {
  status: number;
  text: string;
  finalUrl: string;
}

export type OpenPage = (url: string, signal?: AbortSignal) => Promise<PageAnswer>;

export type ProductPageFailure = 'unreadable' | 'missing' | 'no-product' | 'no-price';

export class ProductPageError extends Error {
  constructor(readonly kind: ProductPageFailure, readonly store: string, detail: string) {
    super(detail);
    this.name = 'ProductPageError';
  }
}

const SHOPS: ReadonlyArray<readonly [host: string, reader: StoreReader]> = [
  ['momoshop.com.tw', momo], ['pchome.com.tw', pchome], ['buy.yahoo.com', yahoo], ['costco.com.tw', costco],
];

function knownShop(host: string): (typeof SHOPS)[number] | undefined {
  return SHOPS.find(([domain]) => host === domain || host.endsWith(`.${domain}`));
}

function shopOf(url: string, ownName = ''): string {
  const host = new URL(url).hostname.toLowerCase();
  return knownShop(host)?.[1].name ?? (ownName || host.replace(/^www\./, ''));
}

function addressOf(link: string): string {
  const url = new URL(link);
  dropTrackingParams(url);
  return `${url.hostname.toLowerCase().replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}${url.search}`;
}

function amountsOf(offer: JsonNode): number[] {
  return [offer.price, offer.lowPrice, offer.highPrice].map(amountOf).filter((amount) => Number.isFinite(amount) && amount > 0);
}

function priceOf(offers: readonly JsonNode[]): number | null {
  const open = offers.filter((offer) => stockState(offer.availability) !== 'out');
  const asked = open.length ? open : offers;
  const amounts = asked.map(amountsOf);
  const isTwd = asked.every((offer) => stringOf(offer.priceCurrency).toUpperCase() === 'TWD');
  return isTwd && amounts.every((list) => list.length) && new Set(amounts.flat()).size === 1 ? amounts[0][0] : null;
}

function stockOf(offers: readonly JsonNode[]): PageStock {
  const states = offers.map((offer) => stockState(offer.availability));
  if (states.some((state) => state === 'in' || state === 'low')) return 'in';
  return states.length > 0 && states.every((state) => state === 'out') ? 'out' : '';
}

function labelOf(variant: JsonNode, product: string): string {
  const picks = [nameOf(variant.color), nameOf(variant.size)].filter(Boolean);
  const own = stringOf(variant.name);
  const more = [product, ...picks].reduce((left, part) => left.replace(part, ' '), own);
  return picks.length && !/[\p{L}\p{N}]/u.test(more) ? picks.join(' / ') : own || picks.join(' / ');
}

function withOwnNames(variants: readonly JsonNode[], product: string): PageOption[] {
  const labels = variants.map((variant) => labelOf(variant, product));
  return variants.map((variant, at) => {
    const offers = offersOf(variant);
    const isShared = labels.filter((label) => label === labels[at]).length > 1;
    const id = stringOf(variant.sku);
    return { label: isShared && id ? `${labels[at]} (${id})` : labels[at], price: priceOf(offers), stock: stockOf(offers) };
  });
}

function areNamed(options: readonly PageOption[]): boolean {
  return options.length === 1 || (options.every((option) => option.label) && new Set(options.map((option) => option.label)).size === options.length);
}

export function parseProductPage(html: string, url: string): ProductPage | null {
  const product = soleProduct(html);
  if (!product) return null;
  const $ = load(html);
  const siteName = metaOf($, 'og:site_name');
  const offers = offersOf(product);
  const title = productName(stringOf(product.name), [nameOf(offers[0]?.seller), siteName]);
  if (!title) return null;
  const variants = Array.isArray(product.hasVariant) ? product.hasVariant.filter(isNode) : [];
  const read = variants.length ? withOwnNames(variants, stringOf(product.name)) : [{ label: '', price: priceOf(offers), stock: stockOf(offers) }];
  const whole = stockState(metaOf($, 'product:availability'));
  const pageStock: PageStock = whole === 'out' ? 'out' : whole && read.length === 1 ? 'in' : '';
  return {
    store: shopOf(url, siteName),
    title,
    id: stringOf(product.productGroupID) || stringOf(product.sku),
    address: addressOf(url),
    stock: whole === 'low' ? 'in' : whole,
    options: areNamed(read) ? read.map((option) => (option.stock ? option : { ...option, stock: pageStock })) : [],
  };
}

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function readProductPage(link: string, open: OpenPage, signal?: AbortSignal): Promise<ProductPage> {
  let answer: PageAnswer;
  try {
    answer = await open(link, signal);
  } catch (err) {
    if (signal?.aborted || err instanceof PrivateAddressRefusedError) throw err;
    throw new ProductPageError('unreadable', shopOf(link), reasonOf(err));
  }
  const url = answer.finalUrl || link;
  const store = shopOf(url);
  if (answer.status === 404 || answer.status === 410) throw new ProductPageError('missing', store, `HTTP ${answer.status}`);
  if (sentToSignIn(link, url)) throw new ProductPageError('unreadable', store, 'sent to a sign-in page');
  let html: string;
  try {
    html = expectOk(answer);
  } catch (err) {
    throw new ProductPageError('unreadable', store, reasonOf(err));
  }
  const page = parseProductPage(html, url);
  if (!page && isVerificationWall(html, load(html)('body').text().trim().length)) {
    throw new ProductPageError('unreadable', store, 'a human-verification page');
  }
  if (!page) throw new ProductPageError('no-product', store, 'no one product in the page\'s data');
  if (!page.options.some((option) => option.price !== null || option.stock === 'out')) {
    throw new ProductPageError('no-price', page.store, 'no single TWD price in the page\'s data');
  }
  return page;
}

function shopHost(address: string): string {
  const host = address.split('/')[0];
  return knownShop(host)?.[0] ?? host;
}

export function isSameProduct(a: Pick<ProductPage, 'id' | 'address'>, b: Pick<ProductPage, 'id' | 'address'>): boolean {
  if (a.id && b.id) return a.id === b.id && shopHost(a.address) === shopHost(b.address);
  const [pathA, queryA] = a.address.split('?');
  const [pathB, queryB] = b.address.split('?');
  const known = new URLSearchParams(queryA);
  return pathA === pathB && [...new URLSearchParams(queryB)].every(([name, value]) => !known.has(name) || known.get(name) === value);
}
