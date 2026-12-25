import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { imageMime, outgoingFile } from './imageDelivery';
import { t } from '../i18n';
import { FlowUserError } from '../flow/userError';
import type { SocketBotOutgoing } from './socketRuntime';

export interface ChatUploadFile {
  name: string;
  data: Uint8Array;
  mime?: string;
  link?: string;
}

export interface ChatUploads {
  files: ChatUploadFile[];
  links: string[];
}

export function textWithLinks(text: string, links: readonly string[]): string {
  return [text, ...links].filter(Boolean).join('\n');
}

export function refusedFilesText(refused: readonly ChatUploadFile[], strings: Record<string, string>): string {
  const links = refused.flatMap(({ link }) => (link ? [link] : []));
  const others = refused.length - links.length;
  return textWithLinks('', [...links, ...(others > 0 ? [t(strings, 'bot.chat.filesNotSent', { count: String(others) })] : [])]);
}

export async function readUploadFiles(
  message: SocketBotOutgoing,
  limits: { max: number; maxBytes: number },
  onLog: (message: string) => void,
  tag: string,
): Promise<ChatUploads> {
  const files: ChatUploadFile[] = [];
  const links: string[] = [];
  let left = '';
  const items = [
    ...(message.pictures ?? []).map((source) => ({ source, picture: true })),
    ...(message.files ?? []).map((source) => ({ source, picture: false })),
  ];
  for (const { source, picture } of items) {
    const skip = (why: string): void => {
      if (picture) links.push(source);
      else left ||= path.basename(source);
      onLog(`${tag} ${picture ? 'a picture from the web' : path.basename(source)} ${why}`);
    };
    if (files.length >= limits.max) {
      skip('is over the per-message count — left out');
      continue;
    }
    if (picture && !/^https?:\/\//i.test(source)) {
      links.push(source);
      continue;
    }
    try {
      const file = await outgoingFile(source, message.imageCompression, message.signal);
      const stat = await fs.stat(file);
      if (stat.size > limits.maxBytes) {
        skip('is over the upload limit — left out');
        continue;
      }
      const mime = imageMime(file);
      files.push({ name: path.basename(file), data: await fs.readFile(file), ...(mime ? { mime } : {}), ...(picture ? { link: source } : {}) });
    } catch (err: unknown) {
      message.signal?.throwIfAborted();
      skip(`could not be read: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (left && (message.required || (!message.text.trim() && files.length + links.length === 0))) {
    throw new FlowUserError('bot.chat.fileRejected', { file: left }, `${tag} file not sent: ${left}`);
  }
  return { files, links };
}
