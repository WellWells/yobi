import { keepImagesForChat } from '../chatMedia';
import { sendLog } from '../helpers';
import { t } from '../i18n';
import type { GeneratedImage } from '../providers/generatedImages';
import type { TelegramReplyTarget } from '../../shared/types';
import type { MemoryNote } from '../../shared/userMemory';

type Strings = Record<string, string>;

export interface PictureSender {
  sendPictureReply(target: TelegramReplyTarget, files: readonly string[], caption: string): Promise<boolean>;
  sendDocumentReply(target: TelegramReplyTarget, file: string, caption: string): Promise<boolean>;
  sendProactiveFile(chatId: number, filePath: string, sendAs: 'auto' | 'document', caption?: string, authorizedPaths?: string[]): Promise<void>;
  sendProactiveAlbum(chatId: number, filePaths: string[], caption?: string, authorizedPaths?: string[], replyTo?: number): Promise<void>;
}

export interface AnswerSender extends PictureSender {
  sendTaskSuccess(target: TelegramReplyTarget, response: string, memoryNotes?: readonly MemoryNote[]): Promise<void>;
}

export async function sendLeadPhotos(
  sender: Pick<PictureSender, 'sendProactiveAlbum'>,
  target: TelegramReplyTarget,
  photos: readonly string[],
): Promise<TelegramReplyTarget> {
  if (photos.length === 0) return target;
  try {
    await sender.sendProactiveAlbum(target.chatId, [...photos], undefined, [...photos], target.requestMessageId);
    return { ...target, requestMessageId: undefined };
  } catch (err) {
    sendLog(`⚠️ [Bot] Place photos not sent to chat ${target.chatId}: ${err instanceof Error ? err.message : String(err)}`);
    return target;
  }
}

export function keepAnswerPictures(images: readonly GeneratedImage[] | undefined, providerLabel: string): Promise<string[]> {
  return images?.length ? keepImagesForChat(images, providerLabel) : Promise.resolve([]);
}

export function answerTextWithPictures(response: string, pictures: number, strings: Strings): string {
  if (response.trim() || pictures === 0) return response;
  return t(strings, 'chat.image.drawn', { count: String(pictures) });
}

export function pictureCaption(text: string, pictures: number, strings: Strings): string {
  const words = text.trim();
  return words === answerTextWithPictures('', pictures, strings).trim() ? '' : words;
}

export async function sendAnswerToTelegram(
  sender: PictureSender,
  target: TelegramReplyTarget,
  text: string,
  files: readonly string[],
  strings: Strings,
  sendText: () => Promise<void>,
  documents: readonly string[] = [],
): Promise<void> {
  if (files.length === 0 && documents.length === 1 && await sender.sendDocumentReply(target, documents[0], text)) return;
  if (!(files.length > 0 && await sender.sendPictureReply(target, files, pictureCaption(text, files.length, strings)))) {
    await sendText();
    await sendPicturesToTelegram(sender, target.chatId, files);
  }
  await sendDocumentsToTelegram(sender, target.chatId, documents);
}

async function sendDocumentsToTelegram(sender: PictureSender, chatId: number, documents: readonly string[]): Promise<void> {
  for (const file of documents) {
    try {
      await sender.sendProactiveFile(chatId, file, 'document', undefined, [...documents]);
    } catch (err) {
      sendLog(`⚠️ [Bot] File not sent to chat ${chatId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

async function sendPicturesToTelegram(sender: PictureSender, chatId: number, files: readonly string[]): Promise<void> {
  if (files.length === 0) return;
  try {
    if (files.length === 1) await sender.sendProactiveFile(chatId, files[0], 'auto', undefined, [...files]);
    else await sender.sendProactiveAlbum(chatId, [...files], undefined, [...files]);
  } catch (err) {
    sendLog(`⚠️ [Bot] Pictures not sent to chat ${chatId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
