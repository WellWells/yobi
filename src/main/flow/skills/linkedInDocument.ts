import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { arr, num, obj, str, type Json } from './jsonPick';
import { isLinkedInMediaHost, linkedInMediaUrl } from './linkedInMedia';
import { stayOnHosts } from './siteFetch';
import type { XMedia } from './xPosts';

/*
 * A document post (a "carousel"): the pages are pictures, and the page itself carries the first
 * three small ones and the address of a manifest. The manifest lists the same pages at several
 * sizes (each a list of its own) and their words. All of them answer a visitor; a list that cannot
 * be read leaves the three pictures the page came with.
 */

/** The pages a forward sends and a chat can take; a long document is cut there. */
export const DOCUMENT_MAX_PAGES = 20;
/** Wide enough to read a page's words, without fetching the largest. */
const PAGE_MIN_WIDTH = 800;
/** Longest document text an analysis is given. */
export const DOCUMENT_TEXT_MAX_CHARS = 8_000;

export interface LinkedInDocument {
  title: string;
  pageCount: number;
  manifestUrl: string;
  /** The small pictures the page itself carries. */
  covers: XMedia[];
}

export interface DocumentPages {
  media: XMedia[];
  /** The pages' words; "" when not asked for, or none. */
  text: string;
}

function page(url: string, width = 0, height = 0): XMedia {
  return { kind: 'photo', image: url, width, height, durationMs: 0, variants: [] };
}

/** The document in a post's viewer config; null when it names no page at all. */
export function linkedInDocument(config: unknown): LinkedInDocument | null {
  const doc = obj(obj(config)?.doc);
  if (!doc) return null;
  const covers = arr(doc.coverPages).flatMap((raw) => {
    const url = linkedInMediaUrl(obj(obj(raw)?.config)?.src);
    return url ? [page(url)] : [];
  });
  const manifestUrl = linkedInMediaUrl(doc.manifestUrl);
  if (covers.length === 0 && !manifestUrl) return null;
  return { title: str(doc.title).trim(), pageCount: num(doc.totalPageCount), manifestUrl, covers };
}

interface PageList {
  url: string;
  width: number;
  height: number;
}

/** The narrowest copy at least `PAGE_MIN_WIDTH` wide, else the widest: the list is in no order. */
export function pageListOf(manifest: Json): PageList | null {
  const lists = arr(manifest.perResolutions).flatMap((raw) => {
    const entry = obj(raw);
    const url = linkedInMediaUrl(entry?.imageManifestUrl);
    return url ? [{ url, width: num(entry?.width), height: num(entry?.height) }] : [];
  }).sort((a, b) => a.width - b.width);
  return lists.find((list) => list.width >= PAGE_MIN_WIDTH) ?? lists.at(-1) ?? null;
}

/** What a document post says in the analysis: each page's words under its number. */
export function documentText(pages: readonly unknown[]): string {
  const lines = pages.flatMap((raw, index) => {
    const words = str(raw).replace(/\s+/g, ' ').trim();
    return words ? [`${index + 1}. ${words}`] : [];
  });
  return lines.join('\n').slice(0, DOCUMENT_TEXT_MAX_CHARS);
}

async function readJson(url: string, signal: AbortSignal | undefined): Promise<Json | undefined> {
  const { status, text } = await fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), Accept: 'application/json' },
    validateRedirectHost: stayOnHosts('LinkedIn', isLinkedInMediaHost),
    signal,
  });
  if (status !== 200) throw new Error(`HTTP ${status}`);
  return obj(JSON.parse(text));
}

/**
 * The document's pages, and their words when `withText`. Anything that cannot be read leaves what
 * the post's page came with; a stop is thrown on.
 */
export async function readDocumentPages(doc: LinkedInDocument, withText: boolean, signal?: AbortSignal): Promise<DocumentPages> {
  const pages: DocumentPages = { media: doc.covers, text: '' };
  if (!doc.manifestUrl) return pages;
  let textUrl = '';
  try {
    const manifest = await readJson(doc.manifestUrl, signal) ?? {};
    textUrl = linkedInMediaUrl(manifest.transcriptManifestUrl);
    const list = pageListOf(manifest);
    const urls = list ? arr((await readJson(list.url, signal))?.pages).map(linkedInMediaUrl).filter(Boolean) : [];
    if (urls.length > 0) pages.media = urls.slice(0, DOCUMENT_MAX_PAGES).map((url) => page(url, list?.width, list?.height));
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`💼 [LinkedIn] Document pages not read (${err instanceof Error ? err.message : String(err)}) — the first ${doc.covers.length} only`);
  }
  if (!withText || !textUrl) return pages;
  try {
    pages.text = documentText(arr((await readJson(textUrl, signal))?.pages));
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`💼 [LinkedIn] Document text not read (${err instanceof Error ? err.message : String(err)})`);
  }
  return pages;
}
