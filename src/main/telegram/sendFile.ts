import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { InputFile } from 'grammy';
import { resolveSafeLocalAttachment } from '../attachmentGuard';
import { getErrorMessage } from './errors';
import {
  extractResponseSection, formatResponseForTelegramHtml, telegramVisibleLength, fitTelegramCaption,
  TELEGRAM_CAPTION_LIMIT,
} from './formatter';
import { imageMime, outgoingFile } from '../botChat/imageDelivery';
import { fetchOptimizedImage } from './remoteImage';
import { flowButtonKeyboard } from './flowButtons';
import type { BotSendExtras, TelegramSendAs } from '../flow/types';
import { probeMedia } from '../youtubeDownload';
import type { MediaProbe } from '../youtubeDownload';
import { TELEGRAM_UPLOAD_LIMIT_BYTES } from '../../shared/ytdl';
import { largeUploadReady, uploadLargeFile } from './largeUpload';
import type { LargeUploadFile } from './largeUpload';
import { TELEGRAM_LARGE_UPLOAD_FAILED, TELEGRAM_LARGE_UPLOAD_NOT_READY } from './largeUploadError';
import { MTPROTO_ERROR_PREFIX } from './mtproto/errors';
import { jpegName, webpFileAsJpeg } from './webpPhoto';
import { botIdOf, sendWithSavedFileId, uploadIdentity } from './fileIdCache';
import { replyMarkupFor, quoteOf } from './sendText';
import type { TelegramMessagingContext, ReplyQuote } from './sendText';

export async function fileIsGif(resolvedPath: string): Promise<boolean> {
  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(resolvedPath, 'r');
    const buf = Buffer.alloc(4);
    const { bytesRead } = await handle.read(buf, 0, 4, 0);
    return bytesRead === 4 && buf.toString('ascii') === 'GIF8';
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => {});
  }
}

async function fileLooksLikeImage(resolvedPath: string): Promise<boolean> {
  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(resolvedPath, 'r');
    const buf = Buffer.alloc(16);
    const { bytesRead } = await handle.read(buf, 0, 16, 0);
    if (bytesRead < 4) return false;
    const ascii = (start: number, end: number): string => buf.toString('ascii', start, end);
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
    if (buf[0] === 0x89 && ascii(1, 4) === 'PNG') return true;
    if (ascii(0, 4) === 'GIF8') return true;
    if (ascii(0, 2) === 'BM') return true;
    if (ascii(0, 2) === 'II' && buf[2] === 0x2a && buf[3] === 0x00) return true;
    if (ascii(0, 2) === 'MM' && buf[2] === 0x00 && buf[3] === 0x2a) return true;
    if (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) return true;
    if (bytesRead >= 12) {
      if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return true;
      if (ascii(4, 8) === 'ftyp') {
        const brand = ascii(8, 12);
        if (['avif', 'avis', 'heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) {
          return true;
        }
      }
    }
    return false;
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => {});
  }
}

export const AUDIO_FILE_RE = /\.(?:mp3|m4a)$/i;

export interface AudioMeta {
  title?: string;
  performer?: string;
  duration?: number;
}

export function audioMeta(probe: MediaProbe | null): AudioMeta {
  return {
    ...(probe?.title ? { title: probe.title } : {}),
    ...(probe?.artist ? { performer: probe.artist } : {}),
    ...(probe?.durationSec ? { duration: Math.round(probe.durationSec) } : {}),
  };
}

export interface VideoMeta {
  width?: number;
  height?: number;
  duration?: number;
}

export function videoMeta(probe: MediaProbe | null): VideoMeta {
  return {
    ...(probe?.width ? { width: probe.width } : {}),
    ...(probe?.height ? { height: probe.height } : {}),
    ...(probe?.durationSec ? { duration: Math.round(probe.durationSec) } : {}),
  };
}

export async function largeFileId(mctx: TelegramMessagingContext, chatId: number, file: LargeUploadFile): Promise<string> {
  if (!largeUploadReady()) throw new Error(TELEGRAM_LARGE_UPLOAD_NOT_READY);
  try {
    return await uploadLargeFile(chatId, file, mctx.signal);
  } catch (err: unknown) {
    mctx.signal?.throwIfAborted();
    mctx.onLog(`[telegram] large upload of ${file.path} failed: ${String(err)}`);
    if (err instanceof Error && err.message.startsWith(MTPROTO_ERROR_PREFIX)) throw err;
    throw new Error(TELEGRAM_LARGE_UPLOAD_FAILED);
  }
}

export function overUploadLimit(sizeBytes: number): boolean {
  return sizeBytes > TELEGRAM_UPLOAD_LIMIT_BYTES;
}

type CaptionedOpts = { caption?: string; parse_mode?: 'HTML'; reply_markup?: ReturnType<typeof flowButtonKeyboard> } & ReplyQuote;

async function sendLargeFile(
  mctx: TelegramMessagingContext,
  bot: TelegramBot,
  chatId: number,
  file: string,
  sendAs: TelegramSendAs,
  opts: CaptionedOpts,
): Promise<void> {
  const botId = botIdOf(bot.token);
  const label = path.basename(file);
  if (sendAs === 'video' && /\.mp4$/i.test(file)) {
    const video = videoMeta(await probeMedia(file).catch(() => null));
    const sendOpts = { ...opts, supports_streaming: true, ...video };
    await sendWithSavedFileId({
      identity: await uploadIdentity(botId, 'video', file),
      byId: (fileId) => bot.api.sendVideo(chatId, fileId, sendOpts),
      upload: async () => bot.api.sendVideo(chatId, await largeFileId(mctx, chatId, { path: file, kind: 'video', video }), sendOpts),
      idOf: (message) => message.video?.file_id,
      onLog: mctx.onLog,
      label,
    });
    return;
  }
  if (sendAs === 'audio' && AUDIO_FILE_RE.test(file)) {
    const audio = audioMeta(await probeMedia(file).catch(() => null));
    const sendOpts = { ...opts, ...audio };
    await sendWithSavedFileId({
      identity: await uploadIdentity(botId, 'audio', file),
      byId: (fileId) => bot.api.sendAudio(chatId, fileId, sendOpts),
      upload: async () => bot.api.sendAudio(chatId, await largeFileId(mctx, chatId, { path: file, kind: 'audio', audio }), sendOpts),
      idOf: (message) => message.audio?.file_id,
      onLog: mctx.onLog,
      label,
    });
    return;
  }
  await sendWithSavedFileId({
    identity: await uploadIdentity(botId, 'document', file),
    byId: (fileId) => bot.api.sendDocument(chatId, fileId, opts),
    upload: async () => bot.api.sendDocument(chatId, await largeFileId(mctx, chatId, { path: file, kind: 'document' }), opts),
    idOf: (message) => message.document?.file_id,
    onLog: mctx.onLog,
    label,
  });
}

export function flowCaptionHtml(mctx: TelegramMessagingContext, caption: string | undefined): string {
  const source = caption ? extractResponseSection(caption, mctx.getStrings()).trim() : '';
  if (!source) return '';
  const fitted = fitTelegramCaption(source);
  const html = formatResponseForTelegramHtml(fitted);
  if (fitted !== source) {
    const whole = telegramVisibleLength(formatResponseForTelegramHtml(source));
    mctx.onLog(`[telegram] caption cut to fit ${TELEGRAM_CAPTION_LIMIT} characters: ${whole} → ${telegramVisibleLength(html)}`);
  }
  return html;
}

export async function sendProactiveFile(
  mctx: TelegramMessagingContext,
  chatId: number,
  filePath: string,
  sendAs: TelegramSendAs,
  caption?: string,
  authorizedPaths?: string[],
  extras?: BotSendExtras,
): Promise<void> {
  const bot = mctx.getBot();
  if (!bot || !mctx.isPollerActive()) {
    throw new Error('Telegram bot is not running');
  }
  const captionHtml = flowCaptionHtml(mctx, caption);
  const captionOpts = {
    ...(captionHtml ? { caption: captionHtml, parse_mode: 'HTML' as const } : {}),
    ...replyMarkupFor(chatId, extras),
    ...quoteOf(extras?.replyTo),
  };
  try {
    const remote = /^https?:\/\//i.test(filePath);
    const compresses = Boolean(extras?.imageCompression) && extras?.imageCompression !== 'original';
    const prepared = sendAs === 'photo' || sendAs === 'auto'
      ? compresses && (!remote || sendAs === 'photo' || Boolean(imageMime(filePath)))
      : sendAs === 'document' && Boolean(imageMime(filePath));
    const isRemote = remote && !prepared;
    const local = remote ? filePath : await resolveSafeLocalAttachment(filePath, authorizedPaths);
    const resolvedLocal = isRemote ? '' : prepared ? await outgoingFile(local, extras?.imageCompression, mctx.signal) : local;
    const media = (): string | InputFile => (isRemote ? filePath : new InputFile(resolvedLocal));

    if (!isRemote && overUploadLimit(await fs.stat(resolvedLocal).then((s) => s.size, () => 0))) {
      await sendLargeFile(mctx, bot, chatId, resolvedLocal, sendAs, captionOpts);
      return;
    }

    const botId = botIdOf(bot.token);
    const label = path.basename(resolvedLocal);
    if (sendAs === 'video' && !isRemote && /\.mp4$/i.test(resolvedLocal)) {
      const probe = await probeMedia(resolvedLocal).catch(() => null);
      const sendOpts = { ...captionOpts, supports_streaming: true, ...videoMeta(probe) };
      await sendWithSavedFileId({
        identity: await uploadIdentity(botId, 'video', resolvedLocal),
        byId: (fileId) => bot.api.sendVideo(chatId, fileId, sendOpts),
        upload: () => bot.api.sendVideo(chatId, media(), sendOpts),
        idOf: (message) => message.video?.file_id,
        onLog: mctx.onLog,
        label,
      });
      return;
    }

    if (sendAs === 'audio' && !isRemote && AUDIO_FILE_RE.test(resolvedLocal)) {
      const probe = await probeMedia(resolvedLocal).catch(() => null);
      const sendOpts = { ...captionOpts, ...audioMeta(probe) };
      await sendWithSavedFileId({
        identity: await uploadIdentity(botId, 'audio', resolvedLocal),
        byId: (fileId) => bot.api.sendAudio(chatId, fileId, sendOpts),
        upload: () => bot.api.sendAudio(chatId, media(), sendOpts),
        idOf: (message) => message.audio?.file_id,
        onLog: mctx.onLog,
        label,
      });
      return;
    }

    let mode: 'photo' | 'document' = sendAs === 'auto' ? 'photo' : sendAs === 'video' || sendAs === 'audio' ? 'document' : sendAs;
    if (sendAs === 'auto' && !isRemote) {
      mode = (await fileLooksLikeImage(resolvedLocal)) ? 'photo' : 'document';
    }

    if (!isRemote && mode === 'photo' && await fileIsGif(resolvedLocal)) {
      try {
        await bot.api.sendAnimation(chatId, media(), captionOpts);
      } catch (sendErr: unknown) {
        if (sendAs !== 'auto') throw sendErr;
        mctx.onLog(`[telegram] animation send failed, retrying as document: ${String(sendErr)}`);
        await bot.api.sendDocument(chatId, media(), captionOpts);
      }
      return;
    }

    if (isRemote && mode === 'photo') {
      const optimized = await fetchOptimizedImage(filePath, mctx.onLog);
      if (optimized) {
        await bot.api.sendPhoto(chatId, new InputFile(optimized, 'image.jpg'), captionOpts);
        return;
      }
      mctx.onLog('[telegram] optimized image upload unavailable; falling back to URL send');
    }

    const jpeg = !isRemote && mode === 'photo' ? await webpPhotoJpeg(mctx, resolvedLocal) : null;
    const photo = (): string | InputFile => (jpeg ? new InputFile(jpeg, jpegName(resolvedLocal)) : media());

    const identityOf = async (kind: 'photo' | 'document', bytes: Buffer | null) =>
      (isRemote ? null : await uploadIdentity(botId, kind, resolvedLocal, bytes ?? undefined));
    const documentOpts = sendAs === 'document' && imageMime(resolvedLocal) ? { ...captionOpts, disable_content_type_detection: true } : captionOpts;
    const sendDocument = async (input: () => string | InputFile, bytes: Buffer | null) => sendWithSavedFileId({
      identity: await identityOf('document', bytes),
      byId: (fileId) => bot.api.sendDocument(chatId, fileId, documentOpts),
      upload: () => bot.api.sendDocument(chatId, input(), documentOpts),
      idOf: (message) => message.document?.file_id,
      onLog: mctx.onLog,
      label,
    });
    try {
      if (mode === 'photo') {
        await sendWithSavedFileId({
          identity: await identityOf('photo', jpeg),
          byId: (fileId) => bot.api.sendPhoto(chatId, fileId, captionOpts),
          upload: () => bot.api.sendPhoto(chatId, photo(), captionOpts),
          idOf: (message) => message.photo?.at(-1)?.file_id,
          onLog: mctx.onLog,
          label,
        });
      } else {
        await sendDocument(media, null);
      }
    } catch (sendErr: unknown) {
      if (sendAs === 'auto' && mode === 'photo') {
        mctx.onLog(`[telegram] photo send failed, retrying as document: ${String(sendErr)}`);
        await sendDocument(photo, jpeg);
      } else {
        throw sendErr;
      }
    }
  } catch (err: unknown) {
    mctx.onLog(`[telegram] sendProactiveFile failed for chat ${chatId}: ${String(err)}`);
    throw err;
  }
}

export async function webpPhotoJpeg(mctx: Pick<TelegramMessagingContext, 'webpToJpeg' | 'onLog'>, file: string): Promise<Buffer | null> {
  if (!mctx.webpToJpeg) return null;
  try {
    return await webpFileAsJpeg(file, mctx.webpToJpeg);
  } catch (err: unknown) {
    mctx.onLog(`[telegram] could not make ${path.basename(file)} a JPEG (${getErrorMessage(err)}); sending the file as it is`);
    return null;
  }
}

export type TelegramBot = NonNullable<ReturnType<TelegramMessagingContext['getBot']>>;
