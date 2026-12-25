import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { isImageFile } from '../../shared/imageTools';
import { writeFileAtomic } from '../atomicWrite';
import { declaredExtension, isRunnableName, VIDEO_EXTENSIONS } from '../executableFiles';
import { readCappedBody } from '../telegram/fileDownload';
import { BOT_MEDIA_MAX_BYTES } from './attachmentPlan';
import { botMediaTempDir, safeLocalFileName } from './mediaTemp';
import type { ImageSource } from './imageCommands';

export interface RemoteImage {
  url: string;
  name: string;
  sizeBytes?: number;
}

export function acceptsImage(name = '', mime = ''): boolean {
  if (isRunnableName(name) || VIDEO_EXTENSIONS.has(declaredExtension(name))) return false;
  return isImageFile(name) || /^image\//i.test(mime);
}

export function remoteImages(raw: unknown[], platform: 'discord' | 'slack'): RemoteImage[] {
  const slack = platform === 'slack';
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const file = item as Record<string, unknown>;
    if (file.is_external) return [];
    const name = String((slack ? file.name : file.filename) ?? '');
    if (!acceptsImage(name, String(slack ? file.mimetype : file.content_type))) return [];
    const url = String((slack ? file.url_private_download ?? file.url_private : file.url) ?? '');
    return [{ name, url, ...(typeof file.size === 'number' ? { sizeBytes: file.size } : {}) }];
  });
}

export function remoteSource(file: RemoteImage, platform: 'discord' | 'slack', token?: () => string): ImageSource {
  return {
    sizeBytes: file.sizeBytes,
    load: async () => {
      const url = new URL(file.url);
      const slack = platform === 'slack';
      const allowed = slack
        ? url.origin === 'https://files.slack.com' && url.pathname.startsWith('/files-pri/')
        : url.origin === 'https://cdn.discordapp.com' && /^\/attachments\/\d+\/\d+\//.test(url.pathname);
      if (!allowed || url.username || url.password) throw new Error('Invalid attachment origin');
      const bearer = slack ? token?.() : undefined;
      if (slack && !bearer) throw new Error('Missing Slack authorization');
      return download(url, file.name, bearer);
    },
  };
}

export function downloadLineImage(messageId: string, token: string): Promise<string> {
  if (!/^\d{1,32}$/.test(messageId) || !token) throw new Error('Invalid LINE attachment');
  return download(new URL(`https://api-data.line.me/v2/bot/message/${messageId}/content`), '', token);
}

async function download(url: URL, name: string, bearer?: string): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(60_000), redirect: 'error',
    ...(bearer ? { headers: { Authorization: `Bearer ${bearer}` } } : {}),
  });
  if (res.status !== 200) throw new Error(`Attachment HTTP ${res.status}`);
  const bytes = await readCappedBody(res, BOT_MEDIA_MAX_BYTES);
  if (!bytes?.length) throw new Error('Empty or oversized attachment');
  const dir = botMediaTempDir();
  await mkdir(dir, { recursive: true });
  const path = join(dir, safeLocalFileName(name, isImageFile(name) ? declaredExtension(name) : 'bin'));
  await writeFileAtomic(path, bytes);
  return path;
}
