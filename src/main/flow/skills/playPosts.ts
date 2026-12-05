import { load } from 'cheerio';
import { decodeHtmlEntities } from '../../htmlEntities';
import { playAppUrl } from '../../../shared/linkSites/playLinks';
import { arr, at, initDataBlocks, num, obj, str, type Json } from './jsonPick';
import type { XThread } from './xPosts';

const ICON_HOST = /^https:\/\/play-lh\.googleusercontent\.com\//;

export interface PlayLabels {
  free: string;
  installs: (count: string) => string;
  category: string;
  contentRating: string;
  version: string;
  updated: string;
  android: string;
  whatsNew: string;
}

export interface PlayApp {
  id: string;
  title: string;
  tagline: string;
  developer: string;
  region: string;
  price: string;
  ads: string;
  purchases: string;
  stars: number;
  ratings: number;
  installs: string;
  description: string;
  facts: string;
  notes: string;
  version: string;
  whatsNew: string;
  icon: string;
  link: string;
}

function appRecord(html: string, id: string): unknown[] | undefined {
  for (const data of initDataBlocks(html).values()) {
    const record = at(data, 1, 2);
    if (Array.isArray(record) && at(record, 77, 0) === id) return record;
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

function plainText(html: string): string {
  const text = html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '');
  return decodeHtmlEntities(text).replace(/\n{3,}/g, '\n\n').trim();
}

function regionOf(url: string): string {
  try {
    return (new URL(url).searchParams.get('gl') ?? '').toUpperCase();
  } catch {
    return '';
  }
}

function separatorFor(language: string): string {
  return /^(?:zh|ja)\b/i.test(language) ? '：' : ': ';
}

export function parsePlayPage(html: string, url: string, id: string, labels: PlayLabels): PlayApp | null {
  const record = appRecord(html, id);
  if (!record) return null;
  const ld = softwareNode(html);
  const title = str(at(record, 0, 0)) || str(ld?.name);
  if (!title) return null;
  const language = load(html)('html').attr('lang') ?? '';
  const sep = separatorFor(language);
  const offer = at(record, 57, 0, 0, 0, 0, 1, 0);
  const shownPrice = str(at(offer, 2)).trim();
  const currency = (str(at(offer, 1)) || str(obj(arr(ld?.offers)[0])?.priceCurrency)).toUpperCase();
  const tag = /^[A-Z]{3}$/.test(currency) ? ` (${currency})` : '';
  const facts: Array<[string, string]> = [
    [labels.category, str(at(record, 79, 0, 0, 0))],
    [labels.contentRating, str(at(record, 9, 0))],
    [labels.version, str(at(record, 140, 0, 0, 0))],
    [labels.updated, str(at(record, 145, 0, 0))],
    [labels.android, str(at(record, 140, 1, 1, 0, 0, 1))],
  ];
  const notes = plainText(str(at(record, 144, 1, 1)));
  const icon = str(at(record, 95, 0, 3, 2)) || str(ld?.image);
  return {
    id,
    title,
    tagline: str(at(record, 73, 0, 1)).trim(),
    developer: str(at(record, 37, 0)) || str(obj(ld?.author)?.name),
    region: regionOf(url),
    price: `${shownPrice || labels.free}${tag}`,
    ads: str(at(record, 48, 0)).trim(),
    purchases: str(at(record, 19, 0)).trim(),
    stars: Math.round(num(at(record, 51, 0, 1)) * 10) / 10,
    ratings: num(at(record, 51, 2, 1)),
    installs: str(at(record, 13, 3)).trim(),
    description: plainText(str(at(record, 72, 0, 1))),
    facts: facts.filter(([, value]) => value).map(([label, value]) => `${label}${sep}${value}`).join('\n'),
    notes: notes ? `${labels.whatsNew}\n${notes}` : '',
    version: str(at(record, 140, 0, 0, 0)).trim() || str(at(record, 145, 0, 0)).trim(),
    whatsNew: notes,
    icon: ICON_HOST.test(icon) ? icon : '',
    link: playAppUrl(id, regionOf(url).toLowerCase()),
  };
}

export interface PlaySearchHit {
  id: string;
  name: string;
  developer: string;
}

function namedRecords(node: unknown, found: Map<string, { name: string; developer: string }>, depth = 0): void {
  if (!Array.isArray(node) || depth > 24) return;
  const id = at(node, 0, 0);
  if (typeof id === 'string' && typeof node[3] === 'string' && !found.has(id)) {
    found.set(id, { name: node[3], developer: str(node[14]) });
  }
  for (const child of node) namedRecords(child, found, depth + 1);
}

export function playSearchHits(html: string, limit: number): PlaySearchHit[] {
  const ids = [...new Set([...html.matchAll(/\/store\/apps\/details\?id=([A-Za-z][\w.]*)/g)].map((match) => match[1]))]
    .filter((id) => id.includes('.'))
    .slice(0, limit);
  const named = new Map<string, { name: string; developer: string }>();
  for (const data of initDataBlocks(html).values()) namedRecords(data, named);
  return ids.map((id) => ({ id, name: named.get(id)?.name ?? '', developer: named.get(id)?.developer ?? '' }));
}

export function playCard(app: PlayApp, labels: PlayLabels): string {
  const card = [`**${app.title}**`];
  if (app.tagline) card.push(app.tagline);
  card.push([app.developer, app.region ? `Google Play ${app.region}` : 'Google Play'].filter(Boolean).join(' · '));
  card.push('', app.price);
  if (app.ads) card.push(app.ads);
  if (app.purchases) card.push(app.purchases);
  const rating = app.stars > 0 ? `★ ${app.stars}${app.ratings > 0 ? ` (${app.ratings.toLocaleString('en-US')})` : ''}` : '';
  const installs = app.installs ? labels.installs(app.installs) : '';
  if (rating || installs) card.push([rating, installs].filter(Boolean).join(' · '));
  return card.join('\n');
}

export function readPlayPage(html: string, url: string, id: string, labels: PlayLabels): XThread | null {
  const app = parsePlayPage(html, url, id, labels);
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
      heading: playCard(app, labels),
      title: app.title,
    },
    replies: [],
  };
}
