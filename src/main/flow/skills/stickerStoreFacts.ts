import { config as appConfig } from '../../config';
import { sendLog } from '../../helpers';
import { kakaoPrice, kakaoSetId } from '../../kakaoSticker/item';
import type { KakaoItem } from '../../kakaoSticker/item';
import type { StickerShape, VideoTools } from '../../stickerStore/convert';
import type { PackImage } from '../../lineSticker/fetchPack';
import { packAuthor, packCoverUrl, packTitle } from '../../lineSticker/meta';
import type { PackMeta } from '../../lineSticker/meta';
import type { StorePage } from '../../lineSticker/storePage';
import type { SetSource } from '../../stickerStore/telegramSet';
import type { ThemeImage } from '../../lineSticker/theme';
import type { StickerPick } from '../../../shared/stickerStore';
import { isKakaoShareUrl, parseKakaoStickerUrl } from '../../../shared/linkSites/kakaoStickerLinks';
import type { LineProductKind } from '../../../shared/linkSites/lineStickerLinks';
import type { StickerProductKind, StickerRef, StickerSiteId } from '../../../shared/linkSites/types';
import type { FlowExecutorDeps } from '../types';
import { FlowUserError } from '../userError';

export const LOG_OF: Readonly<Record<StickerSiteId, string>> = { linesticker: 'LINE STORE', kakaoemoticon: 'Kakao' };

export interface StickerStoreIo {
  readMeta(id: string, signal?: AbortSignal): Promise<PackMeta>;
  readEmojiMeta(id: string, signal?: AbortSignal): Promise<PackMeta>;
  readStorePage(kind: LineProductKind, id: string, locale: string, signal?: AbortSignal): Promise<StorePage>;
  downloadImages(meta: PackMeta, signal?: AbortSignal): Promise<PackImage[]>;
  downloadThemeImages(id: string, version: string, signal?: AbortSignal): Promise<ThemeImage[]>;
  resolveKakaoShare(url: string, signal?: AbortSignal): Promise<string | null>;
  readKakaoItem(slug: string, signal?: AbortSignal): Promise<KakaoItem>;
  downloadKakaoPictures(item: KakaoItem, signal?: AbortSignal): Promise<Buffer[]>;
  downloadKakaoStills(item: KakaoItem, signal?: AbortSignal): Promise<Array<Buffer | null>>;
  askWithPictures(deps: FlowExecutorDeps, provider: string, prompt: string, files: readonly string[], signal?: AbortSignal): Promise<string | null>;
  emojiGraceMs: number;
  staticPng(data: Buffer, shape: StickerShape): Buffer;
  videoTools(): Promise<VideoTools | null>;
  keep(prefix: string, id: string, url: string): Promise<string>;
  jobDir(): Promise<string>;
  removeJobDir(dir: string): Promise<void>;
}

export type FactsSource =
  | { store: 'linePack'; meta: PackMeta }
  | { store: 'lineTheme'; version: string }
  | { store: 'kakao'; item: KakaoItem };

export interface Facts {
  site: StickerSiteId;
  kind: StickerProductKind;
  url: string;
  id: string;
  title: string;
  author: string;
  image: string;
  description: string;
  price: string;
  period: string;
  previews: readonly string[];
  count: string;
  type: string;
  emojiMenu: boolean;
  source: FactsSource;
}

export function setSourceOf(facts: Facts): { source: SetSource; id: string; animated: boolean } | null {
  const { source } = facts;
  if (source.store === 'linePack') return { source: source.meta.shop, id: source.meta.id, animated: source.meta.kind !== 'static' };
  if (source.store === 'kakao') return { source: 'kakao', id: kakaoSetId(source.item), animated: false };
  return null;
}

const NO_PAGE: StorePage = { title: '', author: '', description: '', period: '', price: '', previews: [], version: '' };

async function pageOrNothing(ref: StickerRef, kind: LineProductKind, locale: string, io: StickerStoreIo, signal: AbortSignal | undefined): Promise<StorePage> {
  try {
    return await io.readStorePage(kind, ref.id, locale, signal);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`⚠️ [${LOG_OF.linesticker}] The shop page of ${kind} ${ref.id} was not read: ${err instanceof Error ? err.message : String(err)}`);
    return NO_PAGE;
  }
}

function fromPage(page: StorePage): Pick<Facts, 'description' | 'price' | 'period' | 'previews'> {
  return { description: page.description, price: page.price, period: page.period, previews: page.previews };
}

async function lineFacts(ref: StickerRef, kind: LineProductKind, withPage: boolean, io: StickerStoreIo, signal: AbortSignal | undefined): Promise<Facts> {
  const locale = appConfig.locale ?? '';
  const base = { site: ref.site, kind, url: ref.url, id: ref.id };
  if (kind === 'theme') {
    const page = await io.readStorePage('theme', ref.id, locale, signal);
    if (!page.title && !page.version) throw new FlowUserError('flow.error.lineStickerNotFound', {}, `The LINE shop page of theme ${ref.id} names nothing`);
    return {
      ...base, ...fromPage(page), title: page.title || `LINE ${ref.id}`, author: page.author, image: page.previews[0] ?? '',
      count: '', type: '', emojiMenu: false, source: { store: 'lineTheme', version: page.version },
    };
  }
  const meta = kind === 'emoji' ? await io.readEmojiMeta(ref.id, signal) : await io.readMeta(ref.id, signal);
  signal?.throwIfAborted();
  const page = withPage || kind === 'emoji' ? await pageOrNothing(ref, kind, locale, io, signal) : NO_PAGE;
  signal?.throwIfAborted();
  const ownTitle = Object.keys(meta.titles).length > 0 ? packTitle(meta, locale) : '';
  return {
    ...base, ...fromPage(page),
    title: ownTitle || page.title || packTitle(meta, locale),
    author: packAuthor(meta, locale) || page.author,
    image: packCoverUrl(meta),
    count: String(meta.stickerIds.length),
    type: meta.kind,
    emojiMenu: kind === 'emoji',
    source: { store: 'linePack', meta },
  };
}

function kakaoNotFound(what: string): FlowUserError {
  return new FlowUserError('flow.error.kakaoStickerNotFound', {}, `Kakao has no emoticon pack ${what}`);
}

async function kakaoProduct(ref: StickerRef, io: StickerStoreIo, signal: AbortSignal | undefined): Promise<{ slug: string; url: string }> {
  if (!isKakaoShareUrl(ref.url)) return { slug: ref.id, url: ref.url };
  const location = await io.resolveKakaoShare(ref.url, signal);
  let target = '';
  try {
    target = location ? new URL(location, ref.url).href : '';
  } catch {
    target = '';
  }
  const product = parseKakaoStickerUrl(target);
  if (!product || isKakaoShareUrl(product.url)) throw kakaoNotFound(`behind ${ref.url}`);
  return { slug: product.id, url: product.url };
}

async function kakaoFacts(ref: StickerRef, io: StickerStoreIo, signal: AbortSignal | undefined): Promise<Facts> {
  const { slug, url } = await kakaoProduct(ref, io, signal);
  signal?.throwIfAborted();
  const item = await io.readKakaoItem(slug, signal);
  return {
    site: 'kakaoemoticon', kind: 'emoticon', url, id: slug,
    title: item.title || `Kakao ${slug}`, author: item.author, image: item.cover,
    description: '', price: kakaoPrice(item, appConfig.locale ?? ''), period: '', previews: [],
    count: String(item.pictures.length), type: '',
    emojiMenu: item.mini,
    source: { store: 'kakao', item },
  };
}

export function readFacts(ref: StickerRef, withPage: boolean, io: StickerStoreIo, signal: AbortSignal | undefined): Promise<Facts> {
  if (ref.site === 'kakaoemoticon' || ref.kind === 'emoticon') return kakaoFacts(ref, io, signal);
  return lineFacts(ref, ref.kind, withPage, io, signal);
}

export function envelope(facts: Facts, pick: StickerPick, fields: Record<string, string>): string {
  return JSON.stringify({
    output: '',
    chatMedia: '',
    url: facts.url,
    site: facts.site,
    kind: facts.kind,
    title: facts.title,
    author: facts.author,
    description: facts.description,
    price: facts.price,
    period: facts.period,
    count: facts.count,
    type: facts.type,
    pick,
    menuImage: '',
    menuImages: '',
    botText: '',
    replaceLink: '',
    buttons: '',
    buttonLinks: '',
    file: '',
    fileName: '',
    savedLocally: '',
    name: '',
    link: '',
    reused: '',
    skipped: '',
    summary: '',
    isFailed: '0',
    ...fields,
  });
}
