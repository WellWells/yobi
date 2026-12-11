import { decodeHtmlEntities } from '../../htmlEntities';
import { escapePostMarkdown } from '../../../shared/xMedia';
import { storeHost, storeName, type UniqloLink } from '../../../shared/linkSites/uniqloLinks';
import { optionLines, priceText, stockLines, type ItemPrice, type ProductLabels, type ProductOption, type StockItem } from '../../products/productCard';
import { arr, num, obj, str, type Json } from './jsonPick';
import { tidyPostText } from './postText';
import { storeCard } from './uniqloPosts';
import type { XMedia, XPost, XThread } from './xPosts';

const CURRENCY = 'TWD';
const PICTURE_SIZE = '1000';
const STORE_PATH = /^\/hmall\/[\w/.-]+\.(?:jpg|jpeg|png|mp4|html)$/i;

function amount(value: unknown): number {
  const parsed = typeof value === 'string' && value.trim() ? Number(value) : num(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function twStoreUrl(link: Pick<UniqloLink, 'brand'>, path: string): string {
  return STORE_PATH.test(path) && !path.includes('..') ? `https://${storeHost(link)}/tw${path}` : '';
}

export function twProductOf(answer: unknown): Json | undefined {
  const node = obj(answer);
  return node?.success === true ? obj(arr(node.resp)[0]) : undefined;
}

function rowsOf(product: Json): Json[] {
  return arr(obj(product.spuInfo)?.rows).map(obj).filter((row): row is Json => row !== undefined && str(row.enabledFlag) !== 'N');
}

function colorsOf(summary: Json | undefined): ProductOption[] {
  return arr(summary?.colorList)
    .map(obj)
    .map((color) => ({ key: str(color?.colorNo), name: tidyPostText(str(color?.styleText) || str(color?.style)) }))
    .filter((color) => color.key && color.name);
}

function sizesOf(rows: readonly Json[]): ProductOption[] {
  const sizes = new Map<string, { name: string; order: number }>();
  for (const row of rows) {
    const key = str(row.sizeNo);
    if (key && !sizes.has(key)) sizes.set(key, { name: tidyPostText(str(row.sizeText) || str(row.size)), order: amount(row.sizeSequence) });
  }
  return [...sizes].sort((a, b) => a[1].order - b[1].order).map(([key, size]) => ({ key, name: size.name }));
}

function lengthsOf(rows: readonly Json[]): ProductOption[] {
  const lengths = [...new Set(rows.map((row) => tidyPostText(str(row.pantsLength))).filter(Boolean))];
  return lengths.map((length) => ({ key: length, name: length }));
}

function stockOf(product: Json, rows: readonly Json[]): StockItem[] {
  const counts = obj(obj(product.stockInfo)?.expressSkuStocks);
  if (!counts) return [];
  return rows.map((row) => {
    const count = amount(counts[str(row.productId)]);
    const threshold = str(row.stockNoticeFlag) === 'Y' ? amount(row.stockNoticeThreshold) : 0;
    const state: StockItem['state'] = count <= 0 ? 'out' : count <= threshold ? 'low' : 'in';
    return { color: str(row.colorNo), size: str(row.sizeNo), state };
  });
}

function pricesOf(rows: readonly Json[]): ItemPrice[] {
  return rows.flatMap((row) => {
    const usual = amount(row.price);
    const now = amount(row.varyPrice) || usual;
    return usual > 0 ? [{ now: { value: Math.min(now, usual), currency: CURRENCY }, usual: { value: usual, currency: CURRENCY } }] : [];
  });
}

function photo(url: string): XMedia {
  return { kind: 'photo', image: url, width: 0, height: 0, durationMs: 0, variants: [] };
}

function productMedia(product: Json, link: UniqloLink, colors: readonly ProductOption[], rows: readonly Json[]): XMedia[] {
  const images = obj(product.imageInfo);
  const imageRows = obj(images?.rows);
  const linked = str(rows.find((row) => str(row.productId) === link.color)?.colorNo);
  const ordered = [...colors].sort((a, b) => Number(b.key === linked) - Number(a.key === linked));
  const urls: string[] = [];
  for (const color of ordered) {
    const row = rows.find((item) => str(item.colorNo) === color.key);
    urls.push(twStoreUrl(link, str(obj(imageRows?.[str(row?.productId)])?.[`skuPic_${PICTURE_SIZE}`])));
  }
  urls.push(...arr(obj(images?.main)?.[PICTURE_SIZE]).map((path) => twStoreUrl(link, str(path))));
  const media = [...new Set(urls.filter(Boolean))].map(photo);
  const poster = media[0]?.image ?? '';
  const clips = arr(obj(images?.video)?.[PICTURE_SIZE]).map((path) => twStoreUrl(link, str(path))).filter((url) => /\.mp4$/i.test(url));
  for (const clip of new Set(clips)) media.push({ kind: 'video', image: poster, width: 0, height: 0, durationMs: 0, variants: [{ url: clip, bitrate: 0, width: 0, height: 0 }] });
  return media;
}

export function twPageText(html: string): string {
  const text = html
    .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|li|div|h\d|tr)>/gi, '\n')
    .replace(/<[^>]*>/g, '');
  return tidyPostText(decodeHtmlEntities(text));
}

export function twTextPages(product: Json): { instruction: string; materialCare: string; sizeChart: string } {
  const desc = obj(obj(product.spuInfo)?.desc);
  return { instruction: str(desc?.instruction), materialCare: str(desc?.materialCare), sizeChart: str(desc?.sizeChart) };
}

export interface TwTexts {
  instruction?: string;
  materialCare?: string;
}

function reviewPost(review: Json, link: UniqloLink, productName: string): XPost | null {
  const comment = tidyPostText(str(review.comments));
  const id = str(review.commentId);
  if (!comment || !id) return null;
  const fit = amount(review.sizeScore);
  const facts = [
    amount(review.score) > 0 ? `★${amount(review.score)}` : '',
    str(review.sizeAlias),
    str(review.colorAlias),
    str(review.sex),
    str(review.userHeight),
    str(review.userWeight),
    str(review.ageGroup),
    fit > 0 ? `fit ${fit}/5` : '',
  ].map((fact) => tidyPostText(fact)).filter(Boolean);
  const title = tidyPostText(str(review.commentTitle));
  return {
    id,
    author: '',
    name: tidyPostText(str(review.nickName)),
    createdAt: amount(review.commentDate),
    text: [facts.join(' · '), title && title !== productName ? title : '', comment].filter(Boolean).join('\n'),
    link: link.url,
    image: '',
    replyCount: 0,
    likeCount: amount(review.likeNum),
    inReplyTo: link.id,
    isRepost: false,
    media: [],
    quoteMedia: [],
  };
}

export function twReviews(answer: unknown, link: UniqloLink, productName: string): XPost[] {
  const node = obj(answer);
  if (node?.success !== true) return [];
  return arr(node.resp)
    .map(obj)
    .filter((review): review is Json => review !== undefined)
    .map((review) => reviewPost(review, link, productName))
    .filter((post): post is XPost => post !== null);
}

export function twProduct(product: Json, link: UniqloLink, labels: ProductLabels, texts: TwTexts = {}, reviews: XPost[] = []): XThread | null {
  const summary = obj(obj(product.spuInfo)?.summary);
  const name = tidyPostText(str(summary?.name));
  if (!name || str(summary?.productCode).toLowerCase() !== link.product) return null;
  const rows = rowsOf(product);
  const colors = colorsOf(summary);
  const sizes = sizesOf(rows);
  const price = priceText(pricesOf(rows), labels);
  const flags = arr(product.promotionInfo).map((promotion) => tidyPostText(str(promotion))).filter(Boolean);
  const count = amount(summary?.evaluationCount);
  const media = productMedia(product, link, colors, rows);
  const chart = twStoreUrl(link, twTextPages(product).sizeChart);
  return {
    focal: {
      id: link.id,
      author: '',
      name: link.brand,
      createdAt: 0,
      text: [texts.instruction ?? '', texts.materialCare ?? '', chart ? `${labels.sizeChart}: ${chart}` : ''].filter(Boolean).join('\n\n'),
      link: link.url,
      image: media[0]?.image ?? '',
      replyCount: count > 0 ? count : reviews.length,
      likeCount: 0,
      inReplyTo: '',
      isRepost: false,
      media,
      quoteMedia: [],
      heading: storeCard({
        name,
        store: `${storeName(link)} · ${str(summary?.code) || link.product}`,
        price: price ? `${price} ${labels.taxIncluded}` : '',
        flags: [...new Set(flags)].map(escapePostMarkdown).join(' · '),
        stars: Number(amount(summary?.score).toFixed(2)),
        reviews: count,
        facts: [...optionLines(labels, { colors, sizes, lengths: lengthsOf(rows) }), ...stockLines(colors, sizes, stockOf(product, rows), labels)],
      }),
      title: name,
    },
    replies: reviews,
  };
}
