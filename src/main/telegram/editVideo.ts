import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { InputFile, InputMediaBuilder } from 'grammy';
import { resolveSafeLocalAttachment } from '../attachmentGuard';
import type { BotSendExtras } from '../flow/types';
import { probeMedia } from '../youtubeDownload';
import { botIdOf, sendWithSavedFileId, uploadIdentity } from './fileIdCache';
import {
  flowCaptionHtml,
  largeFileId,
  overUploadLimit,
  replyMarkupFor,
  videoMeta,
  type TelegramMessagingContext,
} from './messaging';

/**
 * Telegram's answer when the message itself cannot take the new video (gone, too old, not the
 * bot's, not a media message): nothing to do with the file, so its saved file_id is kept.
 */
const UNEDITABLE_RE = /message (?:can't be edited|to edit not found|is not modified)|MESSAGE_ID_INVALID|there is no media in the message/i;

/** The edit was refused for the message, not the file: the caller sends the video as a new message instead. */
export class TelegramMessageUneditable extends Error {
  constructor(reason: string) {
    super(`Telegram message cannot be edited: ${reason}`);
    this.name = 'TelegramMessageUneditable';
  }
}

/**
 * Puts a local MP4 in place of the video of the bot's own message `messageId` (`editMessageMedia`),
 * with a new caption and buttons — a preview's low quality replaced by the one the person picked
 * on it. Goes by the saved file_id when there is one, a file over the Bot API's upload limit by the
 * large upload's; throws on anything refused, and the caller then sends a new message.
 */
export async function editProactiveVideo(
  mctx: TelegramMessagingContext,
  chatId: number,
  messageId: number,
  filePath: string,
  caption?: string,
  authorizedPaths?: string[],
  extras?: BotSendExtras,
): Promise<void> {
  const bot = mctx.getBot();
  if (!bot || !mctx.isPollerActive()) throw new Error('Telegram bot is not running');
  const file = await resolveSafeLocalAttachment(filePath, authorizedPaths);
  if (!/\.mp4$/i.test(file)) throw new Error(`Not an MP4 to put in a video message: ${path.basename(file)}`);
  const captionHtml = flowCaptionHtml(mctx, caption);
  const video = videoMeta(await probeMedia(file).catch(() => null));
  const options = {
    ...(captionHtml ? { caption: captionHtml, parse_mode: 'HTML' as const } : {}),
    supports_streaming: true,
    ...video,
  };
  const markup = replyMarkupFor(chatId, extras);
  const edit = async (media: string | InputFile) => {
    try {
      return await bot.api.editMessageMedia(chatId, messageId, InputMediaBuilder.video(media, options), markup);
    } catch (err: unknown) {
      if (UNEDITABLE_RE.test(String(err))) throw new TelegramMessageUneditable(String(err));
      throw err;
    }
  };
  const large = overUploadLimit(await fs.stat(file).then((s) => s.size, () => 0));
  await sendWithSavedFileId({
    identity: await uploadIdentity(botIdOf(bot.token), 'video', file),
    byId: (fileId) => edit(fileId),
    upload: async () => edit(large ? await largeFileId(mctx, chatId, { path: file, kind: 'video', video }) : new InputFile(file)),
    idOf: (message) => (message === true ? undefined : message.video?.file_id),
    onLog: mctx.onLog,
    label: path.basename(file),
  });
}
