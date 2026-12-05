import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { app } from 'electron';
import { sendLog } from './helpers';
import { saveIntoFolder } from './flow/skills/savedDownloads';
import { writeFileAtomic } from './atomicWrite';
import { generatedImageFileName } from './providers/generatedImages';
import type { GeneratedImage } from './providers/generatedImages';

export const CHAT_MEDIA_MAX_BYTES = 1_000_000_000;

export function chatMediaDir(): string {
  return path.join(app.getPath('userData'), 'chat-media');
}

export async function keepForChat(file: string, fileName: string): Promise<string> {
  const kept = await saveIntoFolder(file, chatMediaDir(), fileName);
  void pruneChatMedia().catch(() => {});
  return kept;
}

export async function copyForChat(file: string): Promise<string | null> {
  const dir = chatMediaDir();
  try {
    await fs.mkdir(dir, { recursive: true });
    const kept = path.join(dir, path.basename(file));
    await writeFileAtomic(kept, await fs.readFile(file));
    return kept;
  } catch (err) {
    sendLog(`⚠️ [Chat media] File not kept: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

export async function keepImagesForChat(images: readonly GeneratedImage[], prefix: string): Promise<string[]> {
  if (images.length === 0) return [];
  const dir = chatMediaDir();
  await fs.mkdir(dir, { recursive: true });
  const now = new Date();
  const kept: string[] = [];
  for (const [index, image] of images.entries()) {
    const file = path.join(dir, generatedImageFileName(prefix, image, index, now));
    try {
      if (await fs.stat(file).then(() => true, () => false)) throw new Error(`${path.basename(file)} already exists`);
      await writeFileAtomic(file, image.bytes);
      kept.push(file);
    } catch (err) {
      sendLog(`⚠️ [Chat media] Picture not kept: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  void pruneChatMedia().catch(() => {});
  return kept;
}

const COVER_TIMEOUT_MS = 10_000;
const COVER_MAX_BYTES = 5_000_000;

export interface ChatCover {
  prefix: string;
  id: string;
  url: string;
  host: RegExp;
}

export async function coverForChat(cover: ChatCover): Promise<string> {
  let url: URL;
  try {
    url = new URL(cover.url);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' || !cover.host.test(url.hostname) || url.username || url.password) return '';
  const named = path.extname(url.pathname).toLowerCase();
  const ext = named === '.webp' || named === '.png' ? named : '.jpg';
  const file = path.join(chatMediaDir(), `${cover.prefix}-${cover.id.replace(/[^\w-]/g, '')}${ext}`);
  if (await fs.stat(file).then((s) => s.isFile() && s.size > 0, () => false)) return file;
  try {
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(COVER_TIMEOUT_MS) });
    const bytes = res.ok ? Buffer.from(await res.arrayBuffer()) : null;
    if (!bytes || bytes.length === 0 || bytes.length > COVER_MAX_BYTES) return '';
    await fs.mkdir(chatMediaDir(), { recursive: true });
    await fs.writeFile(file, bytes);
    void pruneChatMedia().catch(() => {});
    return file;
  } catch (err) {
    sendLog(`⚠️ [Chat media] Cover not fetched (${cover.prefix}-${cover.id}): ${err instanceof Error ? err.message : String(err)}`);
    return '';
  }
}

export function youtubeCoverForChat(videoId: string, image: string): Promise<string> {
  return coverForChat({ prefix: 'yt', id: videoId, url: image, host: /(^|\.)ytimg\.com$/i });
}

export async function pruneChatMedia(maxBytes = CHAT_MEDIA_MAX_BYTES, dir = chatMediaDir()): Promise<number> {
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  const files: Array<{ file: string; size: number; at: number }> = [];
  for (const name of names) {
    const file = path.join(dir, name);
    const stat = await fs.stat(file).catch(() => null);
    if (stat?.isFile()) files.push({ file, size: stat.size, at: stat.mtimeMs });
  }
  let total = files.reduce((sum, f) => sum + f.size, 0);
  let removed = 0;
  for (const f of files.sort((a, b) => a.at - b.at)) {
    if (total <= maxBytes) break;
    await fs.rm(f.file, { force: true }).catch(() => {});
    total -= f.size;
    removed += 1;
  }
  if (removed > 0) sendLog(`🧹 [Chat media] Removed ${removed} old file(s) over the ${Math.round(maxBytes / 1_000_000)} MB cap`);
  return removed;
}
