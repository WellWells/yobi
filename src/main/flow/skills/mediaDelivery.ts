import * as fs from 'node:fs/promises';
import type { PostSource, XMediaDestination } from '../../../shared/xMedia';
import { formatMegabytes } from '../../../shared/ytdl';
import { findSourcedDownload } from '../../downloadsCache';
import { sendLog } from '../../helpers';
import type { XMedia, XPost } from './xPosts';

/** One item to deliver: a local file for Telegram and the computer, a URL LINE fetches itself. */
export interface Delivered {
  /** "" when the chat is handed nothing of its own (`kept`, `link`, `overLimit`). */
  target: string;
  /** LINE shows this before a video plays; "" for a photo, which previews itself. */
  preview: string;
  kind: XMedia['kind'];
  /** What was downloaded; 0 for a URL handed on as it is. */
  bytes: number;
  /** A file LINE cannot fetch from its address, downloaded and kept on the computer instead. */
  kept?: string;
  /** An address anyone may open that LINE does not show as a picture or a video: it goes in the words. */
  link?: string;
  /** Nothing was kept: the file is over the person's download limit. */
  overLimit?: boolean;
  /** What the file is a copy of (`mediaSource`), noted with it in the downloads ledger. */
  source?: string;
  /** The file (`target`, or `kept`) is an earlier paste's, already in the folder: used where it is. */
  reused?: boolean;
}

/** Where a forward's files go and what it reads them from. */
export interface FetchPlan {
  post: XPost;
  site: PostSource;
  stem: string;
  destination: XMediaDestination;
  jobDir: string;
  /** The folder the files are saved in; null for the desktop preview, which keeps them in the chat's. */
  folder: string | null;
  /** The folder a file kept from LINE goes to. */
  keptFolder: string;
  /** The most a file kept from LINE may be (the person's download limit); null for none. */
  keptLimitBytes: number | null;
}

/**
 * The copy an earlier paste of the same link saved (`findSourcedDownload`): used where it is when
 * it sits in `folder`, else copied to `file` in the job folder (another folder, the chat's
 * preview) — either way nothing is fetched from the site. Null when there is none.
 */
export async function earlierCopy(source: string, folder: string | null, file: string): Promise<{ target: string; bytes: number; reused: boolean } | null> {
  let hit: Awaited<ReturnType<typeof findSourcedDownload>> = null;
  try {
    hit = await findSourcedDownload(source, folder ?? undefined);
  } catch {
    // An unreadable ledger is no earlier copy: fetch it.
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
