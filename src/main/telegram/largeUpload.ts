import { TELEGRAM_UPLOAD_LIMIT_BYTES } from '../../shared/ytdl';

export const TELEGRAM_LARGE_UPLOAD_MAX_BYTES = 2000 * 1024 * 1024;

export interface LargeUploadFile {
  path: string;
  kind: 'video' | 'audio' | 'photo' | 'document';
  video?: { width?: number; height?: number; duration?: number };
  audio?: { title?: string; performer?: string; duration?: number };
}

export interface LargeUploader {
  configured(): boolean;
  upload(chatId: string | number, file: LargeUploadFile, signal?: AbortSignal): Promise<string>;
}

let uploader: LargeUploader | null = null;

export function setLargeUploader(next: LargeUploader | null): void {
  uploader = next;
}

export function largeUploadReady(): boolean {
  return uploader?.configured() ?? false;
}

export function telegramSendLimitBytes(): number {
  return largeUploadReady() ? TELEGRAM_LARGE_UPLOAD_MAX_BYTES : TELEGRAM_UPLOAD_LIMIT_BYTES;
}

export async function uploadLargeFile(chatId: string | number, file: LargeUploadFile, signal?: AbortSignal): Promise<string> {
  if (!uploader?.configured()) throw new Error('Large Telegram uploads are not set up');
  return uploader.upload(chatId, file, signal);
}
