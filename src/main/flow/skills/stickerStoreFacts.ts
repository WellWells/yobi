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

/*
 * What the step knows of a sticker shop's product before doing anything with it: one shape for
 * every shop, so the menu, the zip and the Telegram sets are written once.
 *
 * LINE: a sticker pack's title and author are in its CDN meta; an emoji pack's and a theme's only
 * on the shop page, which is also where every product's description and price are. The page is read
 * only when something needs it, and a page that cannot be read costs a sticker or emoji pack only
 * those lines; a theme has nothing else to go by.
 *
 * Kakao: one JSON answer has everything there is (no description). A share link is read once for
 * the product it opens, and from then on the product's own link stands for it.
 */

/** Each shop's name in the log. */
export const LOG_OF: Readonly<Record<StickerSiteId, string>> = { linesticker: 'LINE STORE', kakaoemoticon: 'Kakao' };

/** What the step needs of the outside, so its order of work can be checked without the network. */
export interface StickerStoreIo {
  readMeta(id: string, signal?: AbortSignal): Promise<PackMeta>;
  readEmojiMeta(id: string, signal?: AbortSignal): Promise<PackMeta>;
  readStorePage(kind: LineProductKind, id: string, locale: string, signal?: AbortSignal): Promise<StorePage>;
  downloadImages(meta: PackMeta, signal?: AbortSignal): Promise<PackImage[]>;
  downloadThemeImages(id: string, version: string, signal?: AbortSignal): Promise<ThemeImage[]>;
  /** Where a Kakao share link sends: the redirect's address, or null when it answers without one. */
  resolveKakaoShare(url: string, signal?: AbortSignal): Promise<string | null>;
  readKakaoItem(slug: string, signal?: AbortSignal): Promise<KakaoItem>;
  downloadKakaoPictures(item: KakaoItem, signal?: AbortSignal): Promise<Buffer[]>;
  /** Each emoticon's still picture, in the pack's order; null for one with none. */
  downloadKakaoStills(item: KakaoItem, signal?: AbortSignal): Promise<Array<Buffer | null>>;
  /** Asks a model (blank = the run's) the prompt with these pictures; null when no model at hand can be shown them. */
  askWithPictures(deps: FlowExecutorDeps, provider: string, prompt: string, files: readonly string[], signal?: AbortSignal): Promise<string | null>;
  /** How long the set waits for the emoji once the pictures are converted (`EMOJI_GRACE_MS`). */
  emojiGraceMs: number;
  staticPng(data: Buffer, shape: StickerShape): Buffer;
  videoTools(): Promise<VideoTools | null>;
  /** A picture from the shop kept as a file a chat can show or send; "" when it cannot be fetched. */
  keep(prefix: string, id: string, url: string): Promise<string>;
  jobDir(): Promise<string>;
  removeJobDir(dir: string): Promise<void>;
}

/** Where the product's pictures come from. */
export type FactsSource =
  | { store: 'linePack'; meta: PackMeta }
  | { store: 'lineTheme'; version: string }
  | { store: 'kakao'; item: KakaoItem };

export interface Facts {
  site: StickerSiteId;
  kind: StickerProductKind;
  /** The product's own shop link (a share link, once read, is replaced by it). */
  url: string;
  id: string;
  title: string;
  author: string;
  /** The picture the shop shows the product by. */
  image: string;
  description: string;
  price: string;
  /** A theme's version line. */
  period: string;
  /** A theme's preview pictures. */
  previews: readonly string[];
  /** How many stickers or emoticons; "" for a theme. */
  count: string;
  /** LINE's kind of pack (`static`, `animation`, `popup`); "" for a theme and for Kakao, which does not say. */
  type: string;
  /** The menu offers a custom emoji set (to Premium): a LINE emoji pack, a Kakao mini emoticon pack. */
  emojiMenu: boolean;
  source: FactsSource;
}

/** The Telegram sets a product's pictures can be made into (none for a theme), and whether they move. */
export function setSourceOf(facts: Facts): { source: SetSource; id: string; animated: boolean } | null {
  const { source } = facts;
  if (source.store === 'linePack') return { source: source.meta.shop, id: source.meta.id, animated: source.meta.kind !== 'static' };
  // A Kakao picture says itself whether it moves (`convertAll` reads its bytes).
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
  // A sticker pack's meta names it in the interface's language (the shop has no Simplified Chinese
  // page); an emoji pack's meta names nothing, so its page does.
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

/** The product a share link opens: its redirect must be to a product page, read like a pasted one. */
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
    // A mini emoticon is KakaoTalk's emoji, sent inline with text: offered as custom emoji, as LINE's emoji are.
    emojiMenu: item.mini,
    source: { store: 'kakao', item },
  };
}

/** The product's facts; a LINE sticker pack's shop page is read only for the menu (`withPage`). */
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
    // What this run carried out, or empty when it answers with the menu.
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
