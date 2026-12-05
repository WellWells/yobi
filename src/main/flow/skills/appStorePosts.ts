import { load } from 'cheerio';
import { arr, num, obj, scriptJson, str, type Json } from './jsonPick';
import type { XThread } from './xPosts';

const ICON_HOST = /^https:\/\/is\d-ssl\.mzstatic\.com\//;

interface Annotation {
  title: string;
  summary: string;
  pairs: Array<[name: string, value: string]>;
}

function pageData(html: string): Json | undefined {
  for (const block of scriptJson(html, { sjsOnly: false, marker: '"lockup"' })) {
    const page = obj(obj(arr(obj(block)?.data)[0])?.data);
    if (page?.lockup) return page;
  }
  return undefined;
}

function softwareNode(html: string): Json | undefined {
  const $ = load(html);
  for (const script of $('script[type="application/ld+json"]').toArray()) {
    try {
      const node = obj(JSON.parse($(script).text()));
      if (str(node?.['@type']) === 'SoftwareApplication') return node;
    } catch {
    }
  }
  return undefined;
}

function annotationsOf(page: Json): Annotation[] {
  const items = arr(obj(obj(page.shelfMapping)?.information)?.items);
  return items.flatMap((value) => {
    const item = obj(value);
    if (str(item?.$kind) !== 'Annotation') return [];
    const pairs = arr(item?.items).flatMap((entry): Array<[string, string]> => {
      const pair = obj(entry);
      if (str(pair?.$kind) !== 'textPair') return [];
      const name = str(pair?.leadingText).trim();
      const price = str(pair?.trailingText).trim();
      return name && price ? [[name, price]] : [];
    });
    const title = str(item?.title).trim();
    return title ? [{ title, summary: str(item?.summary).trim(), pairs }] : [];
  });
}

function separatorFor(language: string): string {
  return /^(?:zh|ja)\b/i.test(language) ? '：' : ': ';
}

export function priceAttributes(line: string): string {
  return line.split(' · ').map((part) => part.trim()).filter((part) => part && !/[。．.!！]$/.test(part)).join(' · ');
}

function priceLine(shown: string, offer: Json | undefined, ldOffer: Json | undefined, language: string): string {
  const currency = str(ldOffer?.priceCurrency).toUpperCase();
  const tag = /^[A-Z]{3}$/.test(currency) ? ` (${currency})` : '';
  if (shown) return `${shown}${tag}`;
  const formatted = str(offer?.priceFormatted);
  if (formatted) return `${formatted}${tag}`;
  if (!tag || typeof ldOffer?.price !== 'number') return '';
  try {
    return new Intl.NumberFormat(language || 'en', { style: 'currency', currency }).format(num(ldOffer.price));
  } catch {
    return '';
  }
}

function storefrontOf(page: Json, url: string): string {
  const fromData = str(obj(obj(page.developerAction)?.destination)?.storefront);
  let fromUrl = '';
  try {
    fromUrl = /^\/([a-z]{2})\//i.exec(new URL(url).pathname)?.[1] ?? '';
  } catch {
  }
  return (fromData || fromUrl).toUpperCase();
}

export interface AppStoreApp {
  id: string;
  title: string;
  tagline: string;
  developer: string;
  storefront: string;
  price: string;
  purchases: { heading: string; items: Array<{ name: string; price: string }> } | null;
  stars: number;
  reviews: number;
  description: string;
  facts: string;
  notes: string;
  version: string;
  whatsNew: string;
  icon: string;
  link: string;
  sep: string;
}

export function versionNumber(subtitle: string): string {
  const text = subtitle.trim();
  const start = text.search(/\d/);
  return start < 0 ? text : text.slice(start).trim();
}

export function parseAppStorePage(html: string, url: string, id: string): AppStoreApp | null {
  const page = pageData(html);
  if (!page) return null;
  const lockup = obj(page.lockup);
  const title = str(lockup?.title) || str(page.title);
  if (!title) return null;
  const $ = load(html);
  const ld = softwareNode(html);
  const language = $('html').attr('lang') ?? '';
  const sep = separatorFor(language);
  const offer = obj(page.titleOfferDisplayProperties);
  const rating = obj(ld?.aggregateRating);
  const shown = priceAttributes($('p.attributes').first().nextAll('p.attributes').addBack().last().text().replace(/\s+/g, ' ').trim());
  const annotations = annotationsOf(page);
  const purchases = offer?.hasInAppPurchases === true ? annotations.find((note) => note.pairs.length > 0) : undefined;
  const latest = obj(arr(obj(obj(page.shelfMapping)?.mostRecentVersion)?.items)[0]);
  const icon = str(obj(lockup?.icon)?.template).replace('{w}x{h}{c}.{f}', '512x512bb.png');
  const canonical = str(page.canonicalURL);

  return {
    id,
    title,
    tagline: str(lockup?.subtitle).trim(),
    developer: str(obj(page.developerAction)?.title) || str(obj(ld?.author)?.name),
    storefront: storefrontOf(page, url),
    price: priceLine(shown, offer, obj(ld?.offers), language),
    purchases: purchases
      ? {
        heading: `${purchases.title}${sep}${purchases.summary}`.trim(),
        items: purchases.pairs.map(([name, price]) => ({ name, price })),
      }
      : null,
    stars: num(rating?.ratingValue),
    reviews: num(rating?.reviewCount),
    description: arr(obj(obj(page.shelfMapping)?.description)?.items)
      .map((item) => str(obj(obj(item)?.paragraph)?.text).trim())
      .filter(Boolean)
      .join('\n\n'),
    facts: annotations
      .filter((note) => note !== purchases && note.pairs.length === 0 && note.summary)
      .map((note) => `${note.title}${sep}${note.summary}`)
      .join('\n'),
    notes: [str(latest?.primarySubtitle).trim(), str(latest?.text).trim()].filter(Boolean).join('\n'),
    version: versionNumber(str(latest?.primarySubtitle)),
    whatsNew: str(latest?.text).trim(),
    icon: ICON_HOST.test(icon) ? icon : '',
    link: canonical.startsWith('https://apps.apple.com/') ? canonical : url,
    sep,
  };
}

export function purchaseLines(app: AppStoreApp): string {
  return (app.purchases?.items ?? []).map(({ name, price }) => `- ${name}${app.sep}${price}`).join('\n');
}

export function appStoreCard(app: AppStoreApp): string {
  const card = [`**${app.title}**`];
  if (app.tagline) card.push(app.tagline);
  card.push([app.developer, app.storefront ? `App Store ${app.storefront}` : 'App Store'].filter(Boolean).join(' · '));
  if (app.price) card.push('', app.price);
  if (app.purchases) card.push(app.purchases.heading, purchaseLines(app));
  if (app.stars > 0) card.push(`★ ${app.stars}${app.reviews > 0 ? ` (${app.reviews.toLocaleString('en-US')})` : ''}`);
  return card.join('\n');
}

export function readAppStorePage(html: string, url: string, id: string): XThread | null {
  const app = parseAppStorePage(html, url, id);
  if (!app) return null;
  return {
    focal: {
      id,
      author: '',
      name: app.developer,
      createdAt: 0,
      text: [app.description, app.facts, app.notes].filter(Boolean).join('\n\n'),
      link: app.link,
      image: app.icon,
      replyCount: 0,
      likeCount: 0,
      inReplyTo: '',
      isRepost: false,
      media: [],
      quoteMedia: [],
      heading: appStoreCard(app),
      title: app.title,
    },
    replies: [],
  };
}
