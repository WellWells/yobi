import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import AdmZip from 'adm-zip';
import { coverForChat } from '../../chatMedia';
import { createDownloadJobDir, removeDownloadJobDir } from '../../downloader/jobs';
import { countDownload } from '../../downloader/usage';
import { sendLog } from '../../helpers';
import { getLangCache, t } from '../../i18n';
import { downloadKakaoPictures, downloadKakaoStills, readKakaoItem } from '../../kakaoSticker/fetchItem';
import { KAKAO_CDN_HOST } from '../../kakaoSticker/item';
import { downloadPackImages, readEmojiMeta, readPackMeta } from '../../lineSticker/fetchPack';
import { readStorePage } from '../../lineSticker/storePage';
import { downloadThemeImages } from '../../lineSticker/theme';
import { STATIC_MAX_BYTES, managedVideoTools, staticStickerPng, videoSticker } from '../../stickerStore/convert';
import type { StickerShape, VideoSource } from '../../stickerStore/convert';
import { ensureStickerSet, madeStickerSetLink, setKey } from '../../stickerStore/telegramSet';
import type { SetType, StickerFile } from '../../stickerStore/telegramSet';
import { isAnimatedWebp, writeWebpFrames } from '../../stickerStore/webpFrames';
import { mdLinkDestination, mdLinkLabel } from '../../../shared/citations';
import { parseStickerInput } from '../../../shared/stickerStore';
import type { StepProgress } from '../../../shared/stepProgress';
import { formatMegabytes, isChatDestination, safeVideoFileName } from '../../../shared/ytdl';
import type { FlowExecutorDeps } from '../types';
import { FlowUserError } from '../userError';
import { downloadsFolder } from './fileOps';
import { saveIntoFolder } from './savedDownloads';
import { resolveShortLink } from './siteFetch';
import { LOG_OF, envelope, readFacts, setSourceOf } from './stickerStoreFacts';
import type { Facts, StickerStoreIo } from './stickerStoreFacts';
import { EMOJI_GRACE_MS, askWithPictures, stickerEmoji } from './stickerStoreEmoji';
import type { PackPicture } from './stickerStoreEmoji';
import { menu } from './stickerStoreMenu';
import { resolveYtdlDestination, savedSummary } from './ytdl';
import { chatSendLimitBytes, ytdlAccessFor } from './ytdlAccess';

export type { StickerStoreIo } from './stickerStoreFacts';

/*
 * One sticker shop product (LINE STORE, Kakao), by its shop or share link: alone, its facts and a
 * menu; with "zip", its pictures as a clean archive (a pack's in order, a theme's unpacked); with
 * "sticker", a Telegram sticker set made under the app's Telegram bot; with "emoji" (an emoji or
 * emoticon pack), a custom emoji set. The built-in menu flows (`builtin/stickerFlows.ts`) run it for
 * a pasted link.
 */

/** How many stickers are converted at once: each is one FFmpeg process. */
const CONVERT_CONCURRENCY = 4;

/* The hosts the shops serve the pictures a menu shows from: pack covers, theme previews. */
const PICTURE_HOSTS = new RegExp(`^(?:(?:stickershop|shop)\\.line-scdn\\.net|${KAKAO_CDN_HOST.replace(/\./g, '\\.')})$`, 'i');

export const defaultIo: StickerStoreIo = {
  readMeta: (id, signal) => readPackMeta(id, { signal }),
  readEmojiMeta: (id, signal) => readEmojiMeta(id, { signal }),
  readStorePage: (kind, id, locale, signal) => readStorePage(kind, id, locale, { signal }),
  downloadImages: (meta, signal) => downloadPackImages(meta, { signal }),
  downloadThemeImages: (id, version, signal) => downloadThemeImages(id, version, { signal }),
  resolveKakaoShare: resolveShortLink,
  readKakaoItem: (slug, signal) => readKakaoItem(slug, { signal }),
  downloadKakaoPictures: (item, signal) => downloadKakaoPictures(item, { signal }),
  downloadKakaoStills: (item, signal) => downloadKakaoStills(item, { signal }),
  askWithPictures,
  emojiGraceMs: EMOJI_GRACE_MS,
  staticPng: staticStickerPng,
  videoTools: managedVideoTools,
  keep: (prefix, id, url) => coverForChat({ prefix, id, url, host: PICTURE_HOSTS }),
  jobDir: createDownloadJobDir,
  removeJobDir: removeDownloadJobDir,
};

/*
 * The step's one progress report, "Working…", until the answer replaces it. The video downloader's
 * phases name a video page, merging picture and sound, sending a video: none of that is happening
 * here, and a pack is read, converted and sent within seconds to a minute.
 */
const WORKING: StepProgress = { phase: 'working', label: '', percent: null, downloadedBytes: 0, totalBytes: null, bytesPerSecond: null, etaSeconds: null };

/** `01`, `02`…: the stickers keep the pack's order wherever the files are listed by name. */
function ordinal(index: number): string {
  return String(index + 1).padStart(2, '0');
}

/** A picture's own extension, read from its bytes: Kakao serves PNG and WebP under the same kind of address. */
function pictureExtension(data: Buffer): string {
  if (data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP') return '.webp';
  if (data.subarray(0, 4).toString('latin1') === 'GIF8') return '.gif';
  return '.png';
}

/** A pack's pictures as the shop ships them, in its order: a LINE pack's from its archive, a Kakao pack's one by one. */
export async function packPictures(facts: Facts, io: StickerStoreIo, signal: AbortSignal | undefined): Promise<PackPicture[]> {
  const { source } = facts;
  if (source.store === 'linePack') return (await io.downloadImages(source.meta, signal)).map(({ data, still }) => (still ? { data, still } : { data }));
  if (source.store === 'kakao') return (await io.downloadKakaoPictures(source.item, signal)).map((data) => ({ data }));
  throw new Error(`A ${facts.kind} has no pictures to make stickers of`);
}

/** The archive's entries: a pack's pictures numbered in its order, a theme's under their own names. */
async function zipEntries(facts: Facts, io: StickerStoreIo, signal: AbortSignal | undefined): Promise<Array<{ name: string; data: Buffer }>> {
  if (facts.source.store === 'lineTheme') {
    if (!facts.source.version) throw new Error(`The LINE shop page of theme ${facts.id} names no version to download`);
    return io.downloadThemeImages(facts.id, facts.source.version, signal);
  }
  const pictures = (await packPictures(facts, io, signal)).map((picture) => picture.data);
  // LINE's animated stickers are APNGs, still PNGs by name.
  const named = facts.source.store === 'linePack' ? () => '.png' : pictureExtension;
  return pictures.map((data, index) => ({ name: `${ordinal(index)}${named(data)}`, data }));
}

async function zip(facts: Facts, config: Record<string, string>, io: StickerStoreIo, signal: AbortSignal | undefined): Promise<string> {
  const entries = await zipEntries(facts, io, signal);
  signal?.throwIfAborted();
  const archive = new AdmZip();
  for (const entry of entries) archive.addFile(entry.name, entry.data);
  const jobDir = await io.jobDir();
  try {
    const staged = path.join(jobDir, 'pack.zip');
    await fs.writeFile(staged, archive.toBuffer());
    const sizeBytes = (await fs.stat(staged)).size;
    const fileName = safeVideoFileName(facts.title, '.zip');
    const filePath = await saveIntoFolder(staged, downloadsFolder(config.folder), fileName);
    sendLog(`💾 [${LOG_OF[facts.site]}] Saved ${filePath} (${formatMegabytes(sizeBytes)})`);
    const destination = resolveYtdlDestination('auto', config.__triggerPlatform);
    // Sent back to a chat that takes files; anywhere else it stays here and the answer says where.
    const handedOver = isChatDestination(destination) && sizeBytes <= chatSendLimitBytes(destination);
    const access = await ytdlAccessFor(config);
    return envelope(facts, 'zip', {
      output: filePath,
      file: filePath,
      fileName: path.basename(filePath),
      savedLocally: handedOver ? '0' : '1',
      summary: handedOver ? facts.title : savedSummary({ filePath, sizeBytes }, destination, access.showPath),
    });
  } finally {
    await io.removeJobDir(jobDir).catch(() => {});
  }
}

/**
 * Runs `work` over `items`, at most `limit` at a time, results in the items' order. The first
 * failure stops every lane from taking another item, and is thrown only once the work already
 * under way has come to rest: the caller removes the folder those processes write into.
 */
async function mapLimited<T, R>(items: readonly T[], limit: number, work: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failure: { error: unknown } | null = null;
  const lane = async (): Promise<void> => {
    while (!failure && next < items.length) {
      const index = next++;
      try {
        results[index] = await work(items[index] as T, index);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  if (failure) throw (failure as { error: unknown }).error;
  return results;
}

/**
 * How one picture becomes a video sticker: an animated WebP (Kakao) taken apart into its frames,
 * anything else in a moving pack (LINE's APNGs) read by FFmpeg as it is; null = a still picture.
 */
function videoKind(data: Buffer, packMoves: boolean): 'webp' | 'file' | null {
  if (isAnimatedWebp(data)) return 'webp';
  return packMoves ? 'file' : null;
}

/** The pack's pictures converted into `jobDir`; one that does not fit Telegram's size limit is null. */
async function convertAll(
  pictures: readonly Buffer[], packMoves: boolean, shape: StickerShape, jobDir: string, io: StickerStoreIo, signal: AbortSignal | undefined,
): Promise<Array<StickerFile | null>> {
  const kinds = pictures.map((data) => videoKind(data, packMoves));
  const tools = kinds.some(Boolean) ? await io.videoTools() : null;
  if (kinds.some(Boolean) && !tools) {
    throw new FlowUserError('flow.error.ytdlToolsMissing', {}, 'The download tools (FFmpeg) are not installed, and an animated pack needs them');
  }
  return mapLimited(pictures, CONVERT_CONCURRENCY, async (data, index) => {
    signal?.throwIfAborted();
    const kind = kinds[index];
    if (!kind || !tools) {
      const png = io.staticPng(data, shape);
      if (png.length > STATIC_MAX_BYTES) return null;
      const file = path.join(jobDir, `${ordinal(index)}.png`);
      await fs.writeFile(file, png);
      return { path: file, format: 'static' as const };
    }
    let source: VideoSource = path.join(jobDir, `${ordinal(index)}.apng`);
    if (kind === 'webp') {
      const frames = path.join(jobDir, `${ordinal(index)}-frames`);
      await fs.mkdir(frames);
      source = await writeWebpFrames(data, frames);
    } else {
      await fs.writeFile(source, data);
    }
    const output = path.join(jobDir, `${ordinal(index)}.webm`);
    const fits = await videoSticker(source, output, tools, signal, shape);
    return fits ? { path: output, format: 'video' as const } : null;
  });
}

/**
 * `provider` (a built-in flow's field: the bot's or the chat's model) names the emoji; blank =
 * the run's default model.
 */
async function telegramSet(
  facts: Facts, type: SetType, provider: string, deps: FlowExecutorDeps, io: StickerStoreIo, signal: AbortSignal | undefined,
): Promise<string> {
  const pack = setSourceOf(facts);
  if (!pack) throw new Error(`A ${facts.kind} makes no Telegram set`);
  const strings = getLangCache();
  const log = LOG_OF[facts.site];
  const shape: StickerShape = type === 'custom_emoji' ? 'emoji' : 'sticker';
  let jobDir = '';
  let skipped = 0;
  try {
    const request = { key: setKey(pack.source, pack.id, type), title: facts.title, type };
    const made = await ensureStickerSet(deps.telegramStickers?.(), request, async () => {
      const pictures = await packPictures(facts, io, signal);
      signal?.throwIfAborted();
      jobDir = await io.jobDir();
      // The model names the emoji while the pictures convert; a failed convert stops it too.
      const naming = new AbortController();
      const emojiSignal = signal ? AbortSignal.any([signal, naming.signal]) : naming.signal;
      // Once the pictures are converted the model gets `emojiGraceMs` more; then what it named is kept.
      const late = new AbortController();
      const emojiRequest = { facts, pictures, provider, dir: path.join(jobDir, 'emoji'), deadline: late.signal };
      const emojiWork = stickerEmoji(emojiRequest, deps, io, emojiSignal);
      let converted: Array<StickerFile | null>;
      try {
        converted = await convertAll(pictures.map((picture) => picture.data), pack.animated, shape, jobDir, io, signal);
      } catch (err) {
        naming.abort();
        await emojiWork.catch(() => {});
        throw err;
      }
      const timer = setTimeout(() => late.abort(), io.emojiGraceMs);
      const emoji = await emojiWork.finally(() => clearTimeout(timer));
      const files = converted.flatMap((file, index) => {
        const named = emoji[index];
        if (!file) return [];
        return [named ? { ...file, emoji: named } : file];
      });
      skipped = converted.length - files.length;
      if (skipped > 0) sendLog(`⚠️ [${log}] ${skipped} of ${converted.length} pictures of ${facts.kind} ${facts.id} stayed over Telegram's size limit and were left out`);
      return files;
    }, { signal });
    // The pack's title is the link's words: Telegram shows the title and keeps the long t.me
    // address behind it, LINE writes the title and then the address.
    const link = `[${mdLinkLabel(facts.title) || made.link}](${mdLinkDestination(made.link)})`;
    const said = made.reused
      ? t(strings, `flow.stickerStore.reused${type === 'custom_emoji' ? 'Emoji' : ''}`, { link })
      : t(strings, 'flow.stickerStore.made', { link });
    const text = skipped > 0 ? `${said}\n${t(strings, 'flow.stickerStore.skipped', { count: String(skipped) })}` : said;
    sendLog(`🧩 [${log}] ${made.reused ? 'Already made' : 'Made'} ${made.name}${made.reused ? '' : ` (${made.count} pictures)`}`);
    return envelope(facts, type === 'custom_emoji' ? 'emoji' : 'telegram', {
      output: text, name: made.name, link: made.link, reused: made.reused ? '1' : '0', skipped: String(skipped), summary: text,
    });
  } finally {
    if (jobDir) await io.removeJobDir(jobDir).catch(() => {});
  }
}

async function stickerStore(
  config: Record<string, string>, deps: FlowExecutorDeps, signal: AbortSignal | undefined, io: StickerStoreIo,
): Promise<string> {
  const input = parseStickerInput(config.input ?? '');
  if (!input) throw new FlowUserError('flow.error.stickerNotLink', {}, 'The input has no sticker shop link');
  const facts = await readFacts(input.ref, input.pick === '', io, signal);
  signal?.throwIfAborted();
  if (input.pick === 'zip') return zip(facts, config, io, signal);
  // A theme takes no other word (`parseStickerInput` drops it), so these are a pack's.
  const provider = config.provider ?? '';
  if (input.pick === 'telegram') return telegramSet(facts, 'regular', provider, deps, io, signal);
  if (input.pick === 'emoji') return telegramSet(facts, 'custom_emoji', provider, deps, io, signal);
  return menu(facts, config, io, (key, type) => madeStickerSetLink(deps.telegramStickers?.(), key, type));
}

/**
 * The menu counts nothing; the zip and each kind of set count as one use of the shop's downloader,
 * a failure of theirs as a failed one. A Stop is rethrown as it is.
 */
export async function execStickerStore(
  config: Record<string, string>,
  deps: FlowExecutorDeps,
  signal?: AbortSignal,
  onProgress?: (progress: StepProgress) => void,
  io: StickerStoreIo = defaultIo,
): Promise<string> {
  const input = parseStickerInput(config.input ?? '');
  if (input) onProgress?.(WORKING);
  return countDownload(input?.pick ? input.ref.site : null, signal, () => stickerStore(config, deps, signal, io));
}
