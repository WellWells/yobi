import { decodeHtmlEntities } from '../../htmlEntities';
import { escapePostMarkdown } from '../../../shared/xMedia';
import { storeHost, storeName, type UniqloLink } from '../../../shared/linkSites/uniqloLinks';
import { optionLines, priceText, stockLines, type ItemPrice, type Money, type ProductLabels, type StockItem } from '../../products/productCard';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost, XThread } from './xPosts';
import { tidyPostText } from './postText';

const MEDIA_HOST = 'image.uniqlo.com';
const COPY_WIDTHS = [1_080, 480] as const;
const ORIGINAL_WIDTH = 1_500;
const STOCK_STATES: Readonly<Record<string, StockItem['state']>> = { IN_STOCK: 'in', LOW_STOCK: 'low', STOCK_OUT: 'out' };

interface Choice {
  code: string;
  displayCode: string;
  name: string;
}

function choices(value: unknown): Choice[] {
  return arr(value)
    .map(obj)
    .filter((item): item is Json => item !== undefined && obj(item.display)?.showFlag !== false)
    .map((item) => ({ code: str(item.code), displayCode: str(item.displayCode), name: tidyPostText(str(item.name)) }))
    .filter((item) => item.code && item.name);
}

function colorName(color: Choice): string {
  return color.displayCode ? `${color.displayCode} ${color.name}` : color.name;
}

export function uniqloMediaUrl(raw: string): string {
  try {
    const url = new URL(raw.startsWith('//') ? `https:${raw}` : raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hostname !== MEDIA_HOST) return '';
    return `https://${MEDIA_HOST}${url.pathname}`;
  } catch {
    return '';
  }
}

function photo(url: string): XMedia {
  const copies = [{ url, width: ORIGINAL_WIDTH, height: 0 }, ...COPY_WIDTHS.map((width) => ({ url: `${url}?width=${width}`, width, height: 0 }))];
  return { kind: 'photo', image: url, width: 0, height: 0, durationMs: 0, variants: [], copies };
}

function productMedia(images: Json | undefined, colors: readonly Choice[], linked: string): XMedia[] {
  const main = obj(images?.main);
  const ordered = [...colors].sort((a, b) => Number(b.displayCode === linked) - Number(a.displayCode === linked));
  const seen = new Set<string>();
  const media: XMedia[] = [];
  const add = (item: XMedia | null): void => {
    const key = item?.variants[0]?.url ?? item?.image ?? '';
    if (!item || !key || seen.has(key)) return;
    seen.add(key);
    media.push(item);
  };
  for (const color of ordered) {
    const url = uniqloMediaUrl(str(obj(main?.[color.displayCode])?.image));
    add(url ? photo(url) : null);
  }
  const clips: string[] = [];
  for (const entry of arr(images?.sub).map(obj)) {
    const picture = uniqloMediaUrl(str(entry?.image));
    if (picture) add(photo(picture));
    const clip = uniqloMediaUrl(str(entry?.video));
    if (clip && /\.mp4$/i.test(clip)) clips.push(clip);
  }
  const poster = media[0]?.image ?? '';
  for (const clip of clips) add({ kind: 'gif', image: poster, width: 0, height: 0, durationMs: 0, variants: [{ url: clip, bitrate: 0, width: 0, height: 0 }] });
  return media;
}

function plain(html: string): string {
  const text = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:p|li|div)>/gi, '\n').replace(/<[^>]*>/g, '');
  return tidyPostText(decodeHtmlEntities(text));
}

function money(value: unknown): Money | null {
  const node = obj(value);
  const amount = num(node?.value);
  if (!node || !(amount > 0)) return null;
  const currency = obj(node.currency);
  return { value: amount, currency: str(currency?.code), symbol: str(currency?.symbol) };
}

function priceOf(prices: unknown): ItemPrice | null {
  const node = obj(prices);
  const base = money(node?.base);
  const promo = money(node?.promo);
  if (!base) return promo ? { now: promo, usual: promo } : null;
  return { now: promo && promo.value < base.value ? promo : base, usual: base };
}

function priceLine(details: Json, l2Prices: Json | undefined, labels: ProductLabels): string {
  const all = Object.values(l2Prices ?? {}).map(priceOf).filter((price) => price !== null);
  const own = priceOf(details.prices);
  const price = priceText(all.length ? all : own ? [own] : [], labels);
  if (!price) return '';
  const policy = str(obj(details.prices)?.taxPolicy) || str(details.taxPolicy);
  const tax = policy === 'INCLUSIVE' ? labels.taxIncluded : policy === 'EXCLUSIVE' ? labels.taxExcluded : '';
  return tax ? `${price} ${tax}` : price;
}

function variants(l2s: Json | undefined): StockItem[] {
  const stocks = obj(l2s?.stocks);
  return arr(l2s?.l2s).map(obj).filter((item): item is Json => item !== undefined).map((item) => {
    const code = str(obj(stocks?.[str(item.l2Id)])?.statusCode);
    return {
      color: str(obj(item.color)?.code),
      size: str(obj(item.size)?.code),
      state: code ? (STOCK_STATES[code] ?? 'out') : '',
    };
  });
}

function flagLine(l2s: Json | undefined): string {
  const names = arr(l2s?.l2s).flatMap((item) => {
    const flags = obj(obj(item)?.flags);
    return [...arr(flags?.priceFlags), ...arr(flags?.productFlags)].map((flag) => tidyPostText(str(obj(flag)?.name)));
  });
  return [...new Set(names.filter(Boolean))].map(escapePostMarkdown).join(' · ');
}

function itemNumber(product: string): string {
  return /^[A-Z](\d{6})/.exec(product)?.[1] ?? product;
}

export interface CardParts {
  name: string;
  store: string;
  price: string;
  flags: string;
  stars: number;
  reviews: number;
  facts: readonly string[];
}

export function storeCard(parts: CardParts): string {
  const card = [`**${escapePostMarkdown(parts.name)}**`, parts.store];
  if (parts.price) card.push('', parts.price);
  if (parts.flags) card.push(parts.flags);
  if (parts.stars > 0) card.push(`★ ${parts.stars}${parts.reviews > 0 ? ` (${parts.reviews.toLocaleString('en-US')})` : ''}`);
  if (parts.facts.length) card.push('', ...parts.facts.map(escapePostMarkdown));
  return card.join('\n');
}

export function uniqloCard(details: Json, l2s: Json | undefined, link: UniqloLink, labels: ProductLabels): string {
  const colors = choices(details.colors).map((color) => ({ key: color.code, name: colorName(color) }));
  const sizes = choices(details.sizes).map((size) => ({ key: size.code, name: size.name }));
  const lengths = choices(details.plds).map((length) => ({ key: length.code, name: length.name }));
  const rating = obj(details.rating);
  return storeCard({
    name: tidyPostText(str(details.name)),
    store: `${storeName(link)} · ${itemNumber(link.product)}`,
    price: priceLine(details, obj(l2s?.prices), labels),
    flags: flagLine(l2s),
    stars: num(rating?.average),
    reviews: num(rating?.count),
    facts: [...optionLines(labels, { colors, sizes, lengths }), ...stockLines(colors, sizes, variants(l2s), labels)],
  });
}

function productText(details: Json, labels: ProductLabels, link: UniqloLink): string {
  const material = plain(str(details.composition));
  const care = [plain(str(details.washingInformation)), plain(str(details.careInstruction))].filter(Boolean).join('\n');
  const chart = str(details.sizeChartUrl);
  return [
    plain(str(details.longDescription)) || plain(str(details.shortDescription)),
    plain(str(details.designDetail)),
    plain(str(details.sizeInformation)),
    plain(str(details.freeInformation)),
    material ? `${labels.material}: ${material}` : '',
    care ? `${labels.care}: ${care}` : '',
    chart.startsWith(`https://${storeHost(link)}/`) ? `${labels.sizeChart}: ${chart}` : '',
  ].filter(Boolean).join('\n\n');
}

function reviewPost(review: Json, link: UniqloLink, productName: string): XPost | null {
  const comment = tidyPostText(str(review.comment));
  const id = str(review.reviewId) || String(num(review.reviewId));
  if (!comment || !id) return null;
  const fit = num(review.fit);
  const facts = [
    num(review.rate) > 0 ? `★${num(review.rate)}` : '',
    str(review.purchasedSize),
    str(review.purchasedColorName),
    str(review.heightRange),
    str(review.weightRange),
    str(review.ageRange),
    fit > 0 ? `fit ${fit}/5` : '',
  ].map((fact) => tidyPostText(fact)).filter(Boolean);
  const title = tidyPostText(str(review.title));
  const created = num(review.createDate);
  return {
    id,
    author: '',
    name: tidyPostText(str(review.name)),
    createdAt: created > 0 ? created * 1_000 : 0,
    text: [facts.join(' · '), title && title !== productName ? title : '', comment].filter(Boolean).join('\n'),
    link: link.url,
    image: '',
    replyCount: 0,
    likeCount: num(review.helpfulCount),
    inReplyTo: link.id,
    isRepost: false,
    media: [],
    quoteMedia: [],
  };
}

export function uniqloReviews(answer: unknown, link: UniqloLink, productName: string): XPost[] {
  return arr(obj(obj(answer)?.result)?.reviews)
    .map(obj)
    .filter((review): review is Json => review !== undefined)
    .map((review) => reviewPost(review, link, productName))
    .filter((post): post is XPost => post !== null);
}

export function uniqloResult(answer: unknown): Json | undefined {
  const node = obj(answer);
  return str(node?.status) === 'ok' ? obj(node?.result) : undefined;
}

export function uniqloProduct(details: Json, l2s: Json | undefined, link: UniqloLink, labels: ProductLabels, reviews: XPost[] = []): XThread | null {
  const name = tidyPostText(str(details.name));
  if (!name || str(details.productId).toUpperCase() !== link.product) return null;
  const colors = choices(details.colors);
  const media = productMedia(obj(details.images), colors, link.color);
  const count = num(obj(details.rating)?.count);
  return {
    focal: {
      id: link.id,
      author: '',
      name: link.brand,
      createdAt: 0,
      text: productText(details, labels, link),
      link: link.url,
      image: media[0]?.image ?? '',
      replyCount: count > 0 ? count : reviews.length,
      likeCount: 0,
      inReplyTo: '',
      isRepost: false,
      media,
      quoteMedia: [],
      heading: uniqloCard(details, l2s, link, labels),
      title: name,
    },
    replies: reviews,
  };
}
