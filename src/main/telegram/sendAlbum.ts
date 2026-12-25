import * as fs from 'node:fs/promises';
import { InputFile, InputMediaBuilder } from 'grammy';
import { resolveSafeLocalAttachment } from '../attachmentGuard';
import { markPartlyDelivered } from '../flow/userError';
import { imageMime, outgoingFile, remotePicture } from '../botChat/imageDelivery';
import { isPhotoRefused } from './photoRefused';
import { probeMedia } from '../youtubeDownload';
import { TELEGRAM_ALBUM_MAX, TELEGRAM_UPLOAD_LIMIT_BYTES } from '../../shared/ytdl';
import { jpegName } from './webpPhoto';
import { botIdOf, forgetFileId, isFileIdRefused, rememberFileId, savedFileId, uploadIdentity, type UploadIdentity } from './fileIdCache';
import type { Message } from 'grammy/types';
import { quoteOf } from './sendText';
import type { TelegramMessagingContext, ReplyQuote } from './sendText';
import {
  fileIsGif, AUDIO_FILE_RE, audioMeta, videoMeta, largeFileId, overUploadLimit, flowCaptionHtml,
  sendProactiveFile, webpPhotoJpeg,
} from './sendFile';
import type { AudioMeta, VideoMeta, TelegramBot } from './sendFile';

function isTooLargeError(err: unknown): boolean {
  return /\b413\b|too large/i.test(String(err));
}
export type CaptionOpts = { caption?: string; parse_mode?: 'HTML' };

interface AlbumFile {
  asFile?: true;
  path: string;
  sizeBytes: number;
  kind: 'video' | 'photo' | 'audio' | 'document';
  video?: VideoMeta;
  audio?: AudioMeta;
  jpeg?: Buffer;
}

function albumUpload(file: AlbumFile): InputFile {
  return file.jpeg ? new InputFile(file.jpeg, jpegName(file.path)) : new InputFile(file.path);
}

async function sendByFileId(bot: TelegramBot, chatId: number, file: AlbumFile, fileId: string, opts: CaptionOpts): Promise<void> {
  if (file.kind === 'video') await bot.api.sendVideo(chatId, fileId, { ...opts, supports_streaming: true, ...file.video });
  else if (file.kind === 'audio') await bot.api.sendAudio(chatId, fileId, { ...opts, ...file.audio });
  else if (file.kind === 'photo') await bot.api.sendPhoto(chatId, fileId, opts);
  else await bot.api.sendDocument(chatId, fileId, opts);
}

interface StagedFile {
  messageId: number | null;
  fileId: string | undefined;
  saved?: boolean;
}

function sentFileId(kind: AlbumFile['kind'], message: Message): string | undefined {
  if (kind === 'video') return message.video?.file_id;
  if (kind === 'audio') return message.audio?.file_id;
  if (kind === 'photo') return message.photo?.at(-1)?.file_id;
  return message.document?.file_id;
}

function albumIdentities(bot: TelegramBot, group: readonly AlbumFile[]): Promise<Array<UploadIdentity | null>> {
  const botId = botIdOf(bot.token);
  return Promise.all(group.map((file) => uploadIdentity(botId, file.kind, file.path, file.jpeg)));
}

async function sendSavedAlbum(
  mctx: TelegramMessagingContext,
  bot: TelegramBot,
  chatId: number,
  group: readonly AlbumFile[],
  identities: ReadonlyArray<UploadIdentity | null>,
  caption: CaptionOpts,
  quote: ReplyQuote,
): Promise<boolean> {
  const known = identities.filter((id): id is UploadIdentity => id !== null);
  if (known.length !== group.length) return false;
  const saved = await Promise.all(known.map((id) => savedFileId(id).catch(() => null)));
  if (!saved.every((id): id is string => Boolean(id))) return false;
  try {
    await bot.api.sendMediaGroup(chatId, albumMedia(group, saved, caption), quote);
  } catch (err: unknown) {
    if (!isFileIdRefused(err)) throw err;
    await Promise.all(known.map((id) => forgetFileId(id).catch(() => {})));
    mctx.onLog(`[telegram] album by saved file_ids refused (${String(err)}); uploading it again`);
    return false;
  }
  mctx.onLog(`♻️ [telegram] Album of ${group.length} sent by their saved file_ids — no upload`);
  await Promise.all(known.map((id, index) => rememberFileId(id, saved[index]).catch(() => {})));
  return true;
}

async function rememberAlbum(group: readonly AlbumFile[], identities: ReadonlyArray<UploadIdentity | null>, messages: readonly Message[]): Promise<void> {
  for (const [index, file] of group.entries()) {
    const identity = identities[index];
    const fileId = messages[index] ? sentFileId(file.kind, messages[index]) : undefined;
    if (identity && fileId) await rememberFileId(identity, fileId).catch(() => {});
  }
}

function albumMedia(group: readonly AlbumFile[], media: ReadonlyArray<string | InputFile>, caption: CaptionOpts) {
  return group.map((file, index) => {
    const captioned = index === 0 ? caption : {};
    if (file.kind === 'video') return InputMediaBuilder.video(media[index], { ...captioned, supports_streaming: true, ...file.video });
    if (file.kind === 'photo') return InputMediaBuilder.photo(media[index], captioned);
    if (file.kind === 'audio') return InputMediaBuilder.audio(media[index], { ...captioned, ...file.audio });
    return InputMediaBuilder.document(media[index], { ...captioned, ...(file.asFile ? { disable_content_type_detection: true } : {}) });
  }) as Array<ReturnType<typeof InputMediaBuilder.video>>;
}

const ALBUM_PHOTO_RE = /\.(?:jpe?g|png|webp)$/i;
const ALBUM_VIDEO_RE = /\.mp4$/i;

async function albumAudio(file: string, index: number, total: number): Promise<AudioMeta> {
  const meta = audioMeta(await probeMedia(file).catch(() => null));
  if (total < 2 || !meta.title) return meta;
  return { ...meta, title: `${meta.title} (${index + 1}/${total})` };
}

async function sendAlbumByFileId(
  mctx: TelegramMessagingContext,
  bot: TelegramBot,
  chatId: number,
  group: readonly AlbumFile[],
  caption: CaptionOpts,
  quote: ReplyQuote = {},
): Promise<void> {
  const identities = await albumIdentities(bot, group);
  let captionSent = false;
  const failed = (err: unknown): unknown => (captionSent && err instanceof Error ? markPartlyDelivered(err) : err);
  const stage = async (index: number): Promise<StagedFile> => {
    const file = group[index];
    let entry: StagedFile;
    if (overUploadLimit(file.sizeBytes)) {
      const fileId = await largeFileId(mctx, chatId, { path: file.path, kind: file.kind, video: file.video, audio: file.audio });
      entry = { messageId: null, fileId };
    } else {
      const opts = { ...(index === 0 ? { ...caption, ...quote } : {}), disable_notification: true };
      const upload = albumUpload(file);
      let message: Message;
      if (file.kind === 'video') message = await bot.api.sendVideo(chatId, upload, { ...opts, supports_streaming: true, ...file.video });
      else if (file.kind === 'audio') message = await bot.api.sendAudio(chatId, upload, { ...opts, ...file.audio });
      else if (file.kind === 'photo') message = await bot.api.sendPhoto(chatId, upload, opts);
      else message = await bot.api.sendDocument(chatId, upload, opts);
      entry = { messageId: message.message_id, fileId: sentFileId(file.kind, message) };
      if (index === 0 && caption.caption) captionSent = true;
    }
    const identity = identities[index];
    if (identity && entry.fileId) await rememberFileId(identity, entry.fileId).catch(() => {});
    return entry;
  };
  const staged: StagedFile[] = [];
  for (const index of group.keys()) {
    const identity = identities[index];
    const saved = identity ? await savedFileId(identity).catch(() => null) : null;
    staged.push(saved ? { messageId: null, fileId: saved, saved: true } : await stage(index).catch((err: unknown) => { throw failed(err); }));
  }
  const sendLargeAlone = async (): Promise<void> => {
    for (const [index, entry] of staged.entries()) {
      if (entry.messageId !== null || !entry.fileId) continue;
      await sendByFileId(bot, chatId, group[index], entry.fileId, index === 0 ? { ...caption, ...quote } : {}).catch((err: unknown) => { throw failed(err); });
      if (index === 0 && caption.caption) captionSent = true;
    }
  };
  const sendAlbum = async (): Promise<boolean> => {
    const fileIds = staged.map((entry) => entry.fileId);
    if (!fileIds.every((id): id is string => Boolean(id))) {
      mctx.onLog('[telegram] a file did not come back as the expected media; leaving the files as separate messages');
      await sendLargeAlone();
      return false;
    }
    await bot.api.sendMediaGroup(chatId, albumMedia(group, fileIds, caption), quote);
    return true;
  };
  try {
    if (!(await sendAlbum())) return;
  } catch (err: unknown) {
    const reused = [...staged.keys()].filter((index) => staged[index].saved);
    if (reused.length === 0 || !isFileIdRefused(err)) {
      mctx.onLog(`[telegram] album of uploaded files failed (${String(err)}); leaving them as separate messages`);
      await sendLargeAlone();
      return;
    }
    mctx.onLog(`[telegram] album with saved file_ids refused (${String(err)}); uploading those ${reused.length} file(s) again`);
    for (const index of reused) {
      const identity = identities[index];
      if (identity) await forgetFileId(identity).catch(() => {});
      staged[index] = await stage(index).catch((again: unknown) => { throw failed(again); });
    }
    try {
      if (!(await sendAlbum())) return;
    } catch (again: unknown) {
      mctx.onLog(`[telegram] album of uploaded files failed (${String(again)}); leaving them as separate messages`);
      await sendLargeAlone();
      return;
    }
  }
  const reusedCount = staged.filter((entry) => entry.saved).length;
  if (reusedCount > 0) mctx.onLog(`♻️ [telegram] Album sent with ${reusedCount} file(s) by their saved file_id — not uploaded`);
  const singles = staged.flatMap((entry) => (entry.messageId === null ? [] : [entry.messageId]));
  if (singles.length === 0) return;
  await bot.api.deleteMessages(chatId, singles).catch((err: unknown) => {
    mctx.onLog(`[telegram] could not delete the single messages behind the album: ${String(err)}`);
  });
}

export async function sendProactiveAlbum(
  mctx: TelegramMessagingContext,
  chatId: number,
  filePaths: readonly string[],
  caption?: string,
  authorizedPaths?: string[],
  replyTo?: number,
  imageCompression?: string,
  asFiles = false,
): Promise<void> {
  const bot = mctx.getBot();
  if (!bot || !mctx.isPollerActive()) {
    throw new Error('Telegram bot is not running');
  }
  const captionHtml = flowCaptionHtml(mctx, caption);
  const captionOpts: CaptionOpts = captionHtml ? { caption: captionHtml, parse_mode: 'HTML' } : {};
  const quote = quoteOf(replyTo);
  const paths = await Promise.all(filePaths.map(async (p) => {
    const local = /^https?:\/\//i.test(p) ? await remotePicture(p, mctx.signal) : await resolveSafeLocalAttachment(p, authorizedPaths);
    return (asFiles || imageCompression) && imageMime(local) ? outgoingFile(local, imageCompression, mctx.signal) : local;
  }));
  const gifAt = asFiles ? [] : await Promise.all(paths.map((file) => fileIsGif(file)));
  if (gifAt.some(Boolean)) {
    await sendAlbumWithGifs(mctx, chatId, paths, gifAt, caption, replyTo);
    return;
  }
  const asMedia = !asFiles && paths.every((file) => ALBUM_VIDEO_RE.test(file) || ALBUM_PHOTO_RE.test(file));
  const asAudio = !asFiles && paths.every((file) => AUDIO_FILE_RE.test(file));
  const files: AlbumFile[] = await Promise.all(paths.map(async (file, index): Promise<AlbumFile> => {
    const sizeBytes = (await fs.stat(file)).size;
    if (asAudio) return { path: file, sizeBytes, kind: 'audio', audio: await albumAudio(file, index, paths.length) };
    if (!asMedia) return { path: file, sizeBytes, kind: 'document', ...(asFiles && imageMime(file) ? { asFile: true } : {}) };
    if (ALBUM_PHOTO_RE.test(file)) return { path: file, sizeBytes, kind: 'photo' };
    return { path: file, sizeBytes, kind: 'video', video: videoMeta(await probeMedia(file).catch(() => null)) };
  }));
  for (const [index, file] of files.entries()) {
    if (file.kind !== 'photo') continue;
    const jpeg = await webpPhotoJpeg(mctx, file.path);
    if (jpeg) files[index] = { ...file, sizeBytes: jpeg.length, jpeg };
  }
  let start = 0;
  try {
    for (; start < files.length; start += TELEGRAM_ALBUM_MAX) {
      const group = files.slice(start, start + TELEGRAM_ALBUM_MAX);
      const groupCaption = start === 0 ? captionOpts : {};
      const groupQuote = start === 0 ? quote : {};
      if (group.length === 1) {
        const sendAs = group[0].kind === 'photo' ? 'auto' : group[0].kind;
        const extras = start === 0 && replyTo ? { replyTo } : undefined;
        await sendProactiveFile(mctx, chatId, group[0].path, sendAs, start === 0 ? caption : undefined, paths, extras);
        continue;
      }
      const identities = await albumIdentities(bot, group);
      if (await sendSavedAlbum(mctx, bot, chatId, group, identities, groupCaption, groupQuote)) continue;
      const totalBytes = group.reduce((sum, file) => sum + file.sizeBytes, 0);
      if (totalBytes > TELEGRAM_UPLOAD_LIMIT_BYTES) {
        await sendAlbumByFileId(mctx, bot, chatId, group, groupCaption, groupQuote);
        continue;
      }
      try {
        const messages = await bot.api.sendMediaGroup(chatId, albumMedia(group, group.map(albumUpload), groupCaption), groupQuote);
        await rememberAlbum(group, identities, messages);
      } catch (err: unknown) {
        if (isPhotoRefused(err) && group.some((file) => file.kind === 'photo')) {
          mctx.onLog(`[telegram] album photos refused (${String(err)}); sending the album as documents`);
          const asDocuments = group.map((file): AlbumFile => ({ path: file.path, sizeBytes: file.sizeBytes, kind: 'document', jpeg: file.jpeg }));
          const messages = await bot.api.sendMediaGroup(chatId, albumMedia(asDocuments, asDocuments.map(albumUpload), groupCaption), groupQuote);
          await rememberAlbum(asDocuments, await albumIdentities(bot, asDocuments), messages);
          continue;
        }
        if (!isTooLargeError(err)) throw err;
        mctx.onLog(`[telegram] album refused as too large; uploading its ${group.length} files one at a time`);
        await sendAlbumByFileId(mctx, bot, chatId, group, groupCaption, groupQuote);
      }
    }
  } catch (err: unknown) {
    mctx.onLog(`[telegram] sendProactiveAlbum failed for chat ${chatId}: ${String(err)}`);
    throw start > 0 && err instanceof Error ? markPartlyDelivered(err) : err;
  }
}

async function sendAlbumWithGifs(
  mctx: TelegramMessagingContext,
  chatId: number,
  filePaths: readonly string[],
  gifAt: readonly boolean[],
  caption: string | undefined,
  replyTo: number | undefined,
): Promise<void> {
  const authorizedPaths = [...filePaths];
  const rest = filePaths.filter((_file, index) => !gifAt[index]);
  const gifs = filePaths.filter((_file, index) => gifAt[index]);
  if (rest.length > 1) await sendProactiveAlbum(mctx, chatId, rest, caption, authorizedPaths, replyTo);
  else if (rest.length === 1) await sendProactiveFile(mctx, chatId, rest[0], 'auto', caption, authorizedPaths, replyTo ? { replyTo } : undefined);
  for (const [index, gif] of gifs.entries()) {
    const leads = rest.length === 0 && index === 0;
    try {
      await sendProactiveFile(mctx, chatId, gif, 'auto', leads ? caption : undefined, authorizedPaths, leads && replyTo ? { replyTo } : undefined);
    } catch (err: unknown) {
      throw !leads && err instanceof Error ? markPartlyDelivered(err) : err;
    }
  }
}
