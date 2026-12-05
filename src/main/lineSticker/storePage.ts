import { load } from 'cheerio';
import { FlowUserError } from '../flow/userError';
import { fetchStoreFile } from '../stickerStore/storeFetch';
import type { FetchDeps } from '../stickerStore/storeFetch';
import type { LineProductKind } from '../../shared/linkSites/lineStickerLinks';

export const DESCRIPTION_MAX_CHARS = 300;
const PAGE_MAX_BYTES = 2_000_000;
const PREVIEWS_MAX = 4;
const STORE_HOSTS = ['store.line.me'] as const;

const SHOP: Readonly<Record<LineProductKind, string>> = { sticker: 'stickershop', emoji: 'emojishop', theme: 'themeshop' };

const STORE_LANGUAGES: ReadonlySet<string> = new Set(['en', 'ja', 'ko', 'th', 'id', 'zh-Hant']);

export interface StorePage {
  title: string;
  author: string;
  description: string;
  period: string;
  price: string;
  previews: string[];
  version: string;
}

export function storeLanguage(locale: string): string {
  const base = locale.split('-')[0]?.toLowerCase() ?? '';
  if (base === 'zh') return 'zh-Hant';
  return STORE_LANGUAGES.has(base) ? base : 'en';
}

export function STORE_PAGE_URL(kind: LineProductKind, id: string, language: string): string {
  return `https://store.line.me/${SHOP[kind]}/product/${id}/${language}`;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function capped(text: string): string {
  const chars = Array.from(text);
  return chars.length <= DESCRIPTION_MAX_CHARS ? text : `${chars.slice(0, DESCRIPTION_MAX_CHARS - 1).join('').trimEnd()}…`;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function themePreviews(props: string | undefined, id: string): { previews: string[]; version: string } {
  const none = { previews: [], version: '' };
  let json: unknown;
  try {
    json = JSON.parse(props ?? '');
  } catch {
    return none;
  }
  const list = (json as { androidPreviews?: unknown } | null)?.androidPreviews;
  if (!Array.isArray(list)) return none;
  const prefix = `https://shop.line-scdn.net/themeshop/v1/products/${id.slice(0, 2)}/${id.slice(2, 4)}/${id.slice(4, 6)}/${id}/`;
  const shape = new RegExp(`^${escapeRegExp(prefix)}(\\d{1,6})/ANDROID/[A-Za-z-]{2,10}/[A-Za-z0-9_@.-]+\\.png$`);
  const found = list.flatMap((item) => {
    const src = (item as { src?: unknown } | null)?.src;
    const version = typeof src === 'string' ? shape.exec(src)?.[1] : undefined;
    return version && typeof src === 'string' ? [{ src, version }] : [];
  }).slice(0, PREVIEWS_MAX);
  const version = found[0]?.version ?? '';
  if (!version || found.some((preview) => preview.version !== version)) return none;
  return { previews: found.map((preview) => preview.src), version };
}

export function parseStorePage(html: string, kind: LineProductKind, id: string): StorePage {
  const $ = load(html);
  const text = (selector: string): string => oneLine($(selector).first().text());
  const theme = kind === 'theme' ? themePreviews($('[data-liquid-glass-preview-props]').first().attr('data-liquid-glass-preview-props'), id) : null;
  return {
    title: text(`[data-test="${kind}-name-title"]`),
    author: text(`[data-test="${kind}-author"]`),
    description: capped(text('p.mdCMN38Item01Txt')),
    period: text('p.mdCMN38Period'),
    price: text(`[data-test="${kind}-price"]`),
    previews: theme?.previews ?? [],
    version: theme?.version ?? '',
  };
}

function notFound(kind: LineProductKind, id: string): FlowUserError {
  return new FlowUserError('flow.error.lineStickerNotFound', {}, `The LINE shop has no ${kind} ${id}`);
}

export async function readStorePage(kind: LineProductKind, id: string, locale: string, deps: FetchDeps = {}): Promise<StorePage> {
  const body = await fetchStoreFile(STORE_PAGE_URL(kind, id, storeLanguage(locale)), {
    ...deps, store: 'LINE', hosts: STORE_HOSTS, maxBytes: PAGE_MAX_BYTES, notFound: () => notFound(kind, id), notFoundStatuses: [404, 400],
  });
  return parseStorePage(body.toString('utf-8'), kind, id);
}
