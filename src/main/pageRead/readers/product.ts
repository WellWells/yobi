import { load, type CheerioAPI } from 'cheerio';
import { escapeRegExp } from '../../../shared/regex';
import { optionLines, productLabels, shownMoney, stockLines, type ProductLabels, type ProductOption, type StockItem } from '../../products/productCard';
import type { PageRead } from '../pageReader';
import type { PageSiteReader } from './index';
import { htmlText, jsonLdNodes, readerPage } from './readerPage';

export type JsonNode = Record<string, unknown>;

const MAYBE_PRODUCT = /"@type"\s*:\s*(?:\[[^\]]*)?"product|product:price:amount/i;
const ARTICLE_TYPE = /Article|BlogPosting|Report|Review/i;
const OG_PRODUCT_TYPE = /^(?:og:)?product(?:\.item)?$/i;
const SEPARATORS = /^[\s,，、;；|｜-]+/;

const AVAILABILITY: Readonly<Record<string, StockItem['state']>> = {
  instock: 'in',
  onlineonly: 'in',
  limitedavailability: 'low',
  outofstock: 'out',
  soldout: 'out',
  discontinued: 'out',
  instoreonly: 'out',
};
const PICTURE = /^https:\/\/[^\s"'<>]+$/i;
const NOT_A_PHOTO = /\.(?:svg|gif)(?:[?#]|$)/i;
const MAX_PICTURES = 20;

interface Variants {
  colors: ProductOption[];
  sizes: ProductOption[];
  items: StockItem[];
}

interface Product {
  name: string;
  price: string;
  rating: string;
  brand: string;
  description: string;
  siteName: string;
  images: string[];
  variants: Variants;
}

const NO_VARIANTS: Variants = { colors: [], sizes: [], items: [] };

export function stringOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}

export function isNode(value: unknown): value is JsonNode {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isType(node: JsonNode, wanted: string): boolean {
  const type = node['@type'];
  return (Array.isArray(type) ? type : [type]).some((entry) => typeof entry === 'string' && entry.toLowerCase() === wanted);
}

export function nameOf(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  return isNode(value) ? stringOf(value.name) : '';
}

export function offersOf(node: JsonNode): JsonNode[] {
  const own = (Array.isArray(node.offers) ? node.offers : [node.offers]).filter(isNode);
  if (own.length) return own;
  const variants = Array.isArray(node.hasVariant) ? node.hasVariant.filter(isNode) : [];
  return variants.flatMap(offersOf);
}

export function amountOf(value: unknown): number {
  const text = stringOf(value).replace(/,/g, '');
  return text ? Number(text) : Number.NaN;
}

function shown(amount: number): string {
  return amount.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function priceLine(offers: readonly JsonNode[]): string {
  const amounts = offers.flatMap((offer) => [offer.price, offer.lowPrice, offer.highPrice].map(amountOf))
    .filter((amount) => Number.isFinite(amount) && amount > 0);
  if (!amounts.length) return '';
  const currency = stringOf(offers.find((offer) => stringOf(offer.priceCurrency))?.priceCurrency).toUpperCase();
  const low = shownMoney({ value: Math.min(...amounts), currency });
  const high = shownMoney({ value: Math.max(...amounts), currency });
  return low === high ? low : `${low} – ${high}`;
}

function imagesOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(imagesOf);
  if (typeof value === 'string') return [value.trim()];
  return isNode(value) ? [stringOf(value.contentUrl) || stringOf(value.url)] : [];
}

function picturesOf(product: JsonNode, extra: readonly string[] = []): string[] {
  const variants = Array.isArray(product.hasVariant) ? product.hasVariant.filter(isNode) : [];
  const all = [...imagesOf(product.image), ...variants.flatMap((variant) => imagesOf(variant.image)), ...extra]
    .map((url) => (url.startsWith('//') ? `https:${url}` : url))
    .filter((url) => PICTURE.test(url) && !NOT_A_PHOTO.test(url));
  return [...new Set(all)].slice(0, MAX_PICTURES);
}

export function stockState(value: unknown): StockItem['state'] {
  const word = stringOf(value).split('/').pop() ?? '';
  return AVAILABILITY[word.toLowerCase().replace(/\s+/g, '')] ?? '';
}

function variantsOf(product: JsonNode): Variants {
  const variants = Array.isArray(product.hasVariant) ? product.hasVariant.filter(isNode) : [];
  const colors = new Map<string, ProductOption>();
  const sizes = new Map<string, ProductOption>();
  const items = variants.flatMap((variant): StockItem[] => {
    const color = nameOf(variant.color);
    const size = nameOf(variant.size);
    if (color && !colors.has(color)) colors.set(color, { key: color, name: color });
    if (size && !sizes.has(size)) sizes.set(size, { key: size, name: size });
    const state = stockState(offersOf(variant)[0]?.availability);
    return size && state ? [{ color, size, state }] : [];
  });
  const colored = items.every((item) => item.color);
  return {
    colors: [...colors.values()],
    sizes: [...sizes.values()],
    items: colored ? items : items.map((item) => ({ ...item, color: '' })),
  };
}

function ratingLine(rating: unknown): string {
  if (!isNode(rating)) return '';
  const value = amountOf(rating.ratingValue);
  if (!Number.isFinite(value)) return '';
  const count = [rating.reviewCount, rating.ratingCount].map(amountOf).find(Number.isFinite);
  return count === undefined ? `★ ${shown(value)}` : `★ ${shown(value)} (${shown(count)})`;
}

export function productName(name: string, shopNames: readonly string[]): string {
  const parts = name.split(/\s+[|｜]\s+/);
  const last = parts[parts.length - 1];
  const isShop = shopNames.some((shop) => shop && shop.startsWith(last));
  return parts.length > 1 && isShop ? parts.slice(0, -1).join(' | ') : name;
}

function descriptionOf(value: unknown, name: string, siteName: string): string {
  const raw = stringOf(value);
  let text = (/<[a-z][^>]*>/i.test(raw) ? htmlText(raw) : raw).trim();
  if (name && text.startsWith(name)) text = text.slice(name.length).replace(SEPARATORS, '');
  const shopAt = siteName ? text.search(new RegExp(`[,，]\\s*${escapeRegExp(siteName)}(?:[,，]|$)`)) : -1;
  return (shopAt > 0 ? text.slice(0, shopAt) : text).replace(SEPARATORS, '').trim();
}

function metaValues($: CheerioAPI, property: string): string[] {
  return $(`meta[property="${property}"], meta[name="${property}"]`).toArray()
    .map((meta) => ($(meta).attr('content') ?? '').trim())
    .filter(Boolean);
}

export function metaOf($: CheerioAPI, property: string): string {
  return metaValues($, property)[0] ?? '';
}

function productNode(nodes: readonly JsonNode[]): JsonNode | null {
  const groups = nodes.filter((node) => isType(node, 'productgroup'));
  if (groups.length) return groups.length === 1 ? groups[0] : null;
  const products = nodes.filter((node) => isType(node, 'product'));
  return products.length === 1 ? products[0] : null;
}

function isArticle(nodes: readonly JsonNode[]): boolean {
  return nodes.some((node) => [node['@type']].flat().some((type) => typeof type === 'string' && ARTICLE_TYPE.test(type)));
}

export function soleProduct(html: string): JsonNode | null {
  if (!MAYBE_PRODUCT.test(html)) return null;
  const nodes = jsonLdNodes(html);
  return isArticle(nodes) ? null : productNode(nodes);
}

function fromJsonLd(nodes: readonly JsonNode[], ownName: string): Product | null {
  const product = productNode(nodes);
  if (!product) return null;
  const offers = offersOf(product);
  const seller = nameOf(offers[0]?.seller);
  const siteName = seller || ownName;
  const name = productName(stringOf(product.name), [seller, ownName]);
  return {
    name,
    price: priceLine(offers),
    rating: ratingLine(product.aggregateRating),
    brand: nameOf(product.brand),
    description: descriptionOf(product.description, name, siteName),
    siteName,
    images: picturesOf(product),
    variants: variantsOf(product),
  };
}

function fromOpenGraph($: CheerioAPI, ownName: string): Product | null {
  const types = metaValues($, 'og:type');
  if (!types.some((type) => OG_PRODUCT_TYPE.test(type)) || types.some((type) => /article/i.test(type))) return null;
  const name = productName(metaOf($, 'og:title'), [ownName]);
  return {
    name,
    price: priceLine([{ priceCurrency: metaOf($, 'product:price:currency'), price: metaOf($, 'product:price:amount') }]),
    rating: '',
    brand: metaOf($, 'product:brand'),
    description: descriptionOf(metaOf($, 'og:description'), name, ownName),
    siteName: ownName,
    images: picturesOf({}, metaValues($, 'og:image')),
    variants: NO_VARIANTS,
  };
}

function cardText(product: Product, labels: ProductLabels): string {
  const { colors, sizes, items } = product.variants;
  const byColor = items.length > 0 && items.every((item) => item.color);
  const facts = [...optionLines(labels, { colors, sizes }), ...stockLines(byColor ? colors : [], sizes, items, labels)];
  return [product.name, product.price, product.rating, facts.join('\n'), product.description].filter(Boolean).join('\n\n');
}

export function readProduct(html: string, url: string, labels: ProductLabels = productLabels()): PageRead | null {
  if (!MAYBE_PRODUCT.test(html)) return null;
  const nodes = jsonLdNodes(html);
  if (isArticle(nodes)) return null;
  const $ = load(html);
  const ownName = metaOf($, 'og:site_name');
  const product = fromJsonLd(nodes, ownName) ?? fromOpenGraph($, ownName);
  if (!product?.name || !product.price) return null;
  const siteName = product.siteName || new URL(url).hostname;
  const page = readerPage({ title: product.name, author: product.brand, publishedAt: '', siteName, url, text: cardText(product, labels), images: product.images });
  return { ...page, product: true };
}

export const productReader: PageSiteReader = {
  matches: (_url, html) => MAYBE_PRODUCT.test(html),
  read: readProduct,
};
