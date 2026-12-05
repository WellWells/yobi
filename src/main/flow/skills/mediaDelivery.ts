import * as fs from 'node:fs/promises';
import type { PostSource, XMediaDestination } from '../../../shared/xMedia';
import { formatMegabytes } from '../../../shared/ytdl';
import { findSourcedDownload } from '../../downloadsCache';
import { sendLog } from '../../helpers';
import type { XMedia, XPost } from './xPosts';

export interface Delivered {
  target: string;
  preview: string;
  kind: XMedia['kind'];
  bytes: number;
  kept?: string;
  link?: string;
  overLimit?: boolean;
  source?: string;
  reused?: boolean;
}

export interface FetchPlan {
  post: XPost;
  site: PostSource;
  stem: string;
  destination: XMediaDestination;
  jobDir: string;
  folder: string | null;
  keptFolder: string;
  keptLimitBytes: number | null;
}

export async function earlierCopy(source: string, folder: string | null, file: string): Promise<{ target: string; bytes: number; reused: boolean } | null> {
  let hit: Awaited<ReturnType<typeof findSourcedDownload>> = null;
  try {
    hit = await findSourcedDownload(source, folder ?? undefined);
  } catch {
  }
  if (!hit) return null;
  if (folder !== null && hit.inFolder) {
    sendLog(`♻️ [Media] Reusing ${hit.path} (${formatMegabytes(hit.size)}) — downloaded before`);
    return { target: hit.path, bytes: hit.size, reused: true };
  }
  try {
    await fs.copyFile(hit.path, file);
  } catch {
    return null;
  }
  sendLog(`♻️ [Media] Copied ${hit.path} (${formatMegabytes(hit.size)}) — downloaded before`);
  return { target: file, bytes: hit.size, reused: false };
}
