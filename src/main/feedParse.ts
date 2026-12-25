import { load, type Cheerio, type CheerioAPI } from 'cheerio';
import type { AnyNode, Element } from 'domhandler';

export interface RssFeedItem {
  link: string;
  id?: string;
  title?: string;
  pubDate?: string;
  author?: string;
  categories?: string[];
  summary?: string;
}

export const FEED_SUMMARY_MAX_CHARS = 400;

export function feedItemKey(item: RssFeedItem): string {
  return item.id?.trim() || item.link.trim();
}

function toIso(raw: string): string | undefined {
  if (!raw) return undefined;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

function resolveHttp(raw: string, base: string | undefined): string | undefined {
  const value = raw.trim();
  if (!value) return undefined;
  try {
    const href = base ? new URL(value, base).href : new URL(value).href;
    return /^https?:\/\//i.test(href) ? href : undefined;
  } catch {
    return undefined;
  }
}

function baseOf($xml: CheerioAPI, el: Cheerio<AnyNode>, feedUrl: string | undefined): string | undefined {
  const chain = [el, ...el.parents().toArray().map((node) => $xml(node))]
    .map((node) => node.attr('xml:base'))
    .filter((value): value is string => !!value?.trim())
    .reverse();
  let base = feedUrl;
  for (const value of chain) {
    try {
      base = base ? new URL(value.trim(), base).href : new URL(value.trim()).href;
    } catch {
    }
  }
  return base;
}

function childText($el: Cheerio<Element>, tag: string): string {
  return $el.children(tag).first().text().trim();
}

function plainSummary(raw: string): string | undefined {
  if (!raw) return undefined;
  const text = (raw.includes('<') ? load(raw).text() : raw).replace(/\s+/g, ' ').trim();
  if (!text) return undefined;
  return text.length > FEED_SUMMARY_MAX_CHARS ? `${text.slice(0, FEED_SUMMARY_MAX_CHARS).trimEnd()}…` : text;
}

function distinct(values: string[]): string[] | undefined {
  const kept = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  return kept.length > 0 ? kept : undefined;
}

function describing(author: string | undefined, categories: string[] | undefined, summary: string | undefined): Partial<RssFeedItem> {
  return {
    ...(author ? { author } : {}),
    ...(categories ? { categories } : {}),
    ...(summary ? { summary } : {}),
  };
}

function parseRssItems($xml: CheerioAPI, feedUrl: string | undefined): RssFeedItem[] {
  const items: RssFeedItem[] = [];
  $xml('item').each((_, el) => {
    const $el = $xml(el);
    const base = baseOf($xml, $el, feedUrl);
    const guidEl = $el.children('guid').first();
    const guid = guidEl.text().trim();
    const guidIsLink = guid && (guidEl.attr('isPermaLink') ?? 'true').trim().toLowerCase() !== 'false';
    const link = resolveHttp(childText($el, 'link'), base) ?? (guidIsLink ? resolveHttp(guid, base) : undefined);
    if (!link) return;
    const title = childText($el, 'title') || undefined;
    const pubDate = toIso(childText($el, 'pubDate') || childText($el, 'dc\\:date'));
    const id = guid || $el.attr('rdf:about')?.trim() || link;
    const author = childText($el, 'dc\\:creator') || childText($el, 'author') || undefined;
    const categories = distinct($el.children('category').toArray().map((node) => $xml(node).text()));
    const summary = plainSummary(childText($el, 'description') || childText($el, 'content\\:encoded'));
    items.push({ id, link, ...(title ? { title } : {}), ...(pubDate ? { pubDate } : {}), ...describing(author, categories, summary) });
  });
  return items;
}

function atomLink($xml: CheerioAPI, $entry: Cheerio<Element>, feedUrl: string | undefined): string | undefined {
  const alternates = $entry.children('link').toArray()
    .map((el) => $xml(el))
    .filter(($link) => ($link.attr('rel') ?? 'alternate').trim().toLowerCase() === 'alternate')
    .map(($link) => ({ type: ($link.attr('type') ?? '').trim().toLowerCase(), href: resolveHttp($link.attr('href') ?? '', baseOf($xml, $link, feedUrl)) }))
    .filter((link): link is { type: string; href: string } => !!link.href);
  const html = alternates.find((link) => !link.type || link.type === 'text/html' || link.type === 'application/xhtml+xml');
  return html?.href ?? alternates[0]?.href;
}

function atomTitle($entry: Cheerio<Element>): string | undefined {
  const $title = $entry.children('title').first();
  const text = $title.text().trim();
  if (!text) return undefined;
  if (($title.attr('type') ?? '').trim().toLowerCase() === 'html') return load(text).text().trim() || undefined;
  return text;
}

function parseAtomEntries($xml: CheerioAPI, feedUrl: string | undefined): RssFeedItem[] {
  const items: RssFeedItem[] = [];
  $xml('entry').each((_, el) => {
    const $el = $xml(el);
    const base = baseOf($xml, $el, feedUrl);
    const rawId = childText($el, 'id');
    const link = atomLink($xml, $el, feedUrl) ?? resolveHttp(rawId, base);
    if (!link) return;
    const title = atomTitle($el);
    const pubDate = toIso(childText($el, 'published') || childText($el, 'updated'));
    const author = $el.children('author').first().children('name').first().text().trim() || undefined;
    const categories = distinct($el.children('category').toArray()
      .map((node) => $xml(node).attr('label') || $xml(node).attr('term') || ''));
    const summary = plainSummary(childText($el, 'summary') || childText($el, 'content'));
    items.push({ id: rawId || link, link, ...(title ? { title } : {}), ...(pubDate ? { pubDate } : {}), ...describing(author, categories, summary) });
  });
  return items;
}

export function parseRssFeed(rawXml: string, feedUrl?: string): RssFeedItem[] {
  const $xml = load(rawXml, { xmlMode: true });
  const items = parseRssItems($xml, feedUrl);
  return items.length > 0 ? items : parseAtomEntries($xml, feedUrl);
}

export function isFeedDocument(rawXml: string): boolean {
  const $root = load(rawXml, { xmlMode: true }).root();
  return $root.children('rss, rdf\\:RDF').children('channel').length > 0 || $root.children('feed').length > 0;
}
