import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { DOWNLOADS_KEEP_MS } from '../../shared/downloads';
import type { VideoSiteId } from '../../shared/linkSites/types';
import { isChatDestination } from '../../shared/ytdl';
import type { DownloadKind, YtdlDestination } from '../../shared/ytdl';
import { currentDownloadsKeepMs, isCachedDownload, recordDownloads } from '../downloadsCache';
import { isInsideDir, ytdlDataDir } from '../youtubeDownload/paths';

const RECORD_FILE = 'job.json';

export interface DownloadJobRecord {
  site?: VideoSiteId;
  videoId: string;
  variant?: string;
  kind?: DownloadKind;
  audio?: 'low';
  quality: number;
  destination: YtdlDestination;
  anyDestination?: true;
  filePath: string;
  sizeBytes: number;
  savedLocally: boolean;
}

export function downloadJobsRoot(): string {
  return path.join(ytdlDataDir(), 'youtube-jobs');
}

export async function createDownloadJobDir(): Promise<string> {
  const dir = path.join(downloadJobsRoot(), randomBytes(8).toString('hex'));
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

async function jobFolderDone(dir: string, age: number, keepMs: number | null): Promise<boolean> {
  const record = await readJobRecord(dir);
  if (!record) return age >= DOWNLOADS_KEEP_MS;
  if (keepMs !== null && age >= keepMs) return true;
  return !(await recordFilesIntact(record).catch(() => false));
}

export async function cleanupDownloadJobs(now = Date.now()): Promise<number> {
  const root = downloadJobsRoot();
  const names = await fs.readdir(root).catch(() => [] as string[]);
  const keepMs = currentDownloadsKeepMs();
  let removed = 0;
  for (const name of names) {
    const dir = path.join(root, name);
    try {
      const stat = await fs.stat(dir);
      if (!stat.isDirectory() || !(await jobFolderDone(dir, now - stat.mtimeMs, keepMs))) continue;
      await fs.rm(dir, { recursive: true, force: true });
      removed++;
    } catch {
    }
  }
  return removed;
}

export async function removeDownloadJobDir(dir: string): Promise<void> {
  const root = downloadJobsRoot();
  const full = path.resolve(dir);
  if (full === path.resolve(root) || !isInsideDir(root, full)) return;
  await fs.rm(full, { recursive: true, force: true });
}

export async function writeDownloadJobRecord(dir: string, record: DownloadJobRecord): Promise<void> {
  await fs.writeFile(path.join(dir, RECORD_FILE), JSON.stringify(record), 'utf8');
}

function asRecord(value: unknown): DownloadJobRecord | null {
  if (!value || typeof value !== 'object') return null;
  const { parts: _parts, partsBytes: _partsBytes, ...r } = value as Partial<DownloadJobRecord> & { parts?: unknown; partsBytes?: unknown };
  if (r.site !== undefined && typeof r.site !== 'string') return null;
  if (r.variant !== undefined && typeof r.variant !== 'string') return null;
  if (r.kind !== undefined && typeof r.kind !== 'string') return null;
  if (r.audio !== undefined && r.audio !== 'low') return null;
  if (r.anyDestination !== undefined && r.anyDestination !== true) return null;
  if (typeof r.videoId !== 'string' || typeof r.quality !== 'number' || typeof r.filePath !== 'string') return null;
  if (typeof r.sizeBytes !== 'number' || typeof r.savedLocally !== 'boolean') return null;
  if (r.destination !== 'telegram' && r.destination !== 'lineSelf' && r.destination !== 'local') return null;
  return r as DownloadJobRecord;
}

async function readJobRecord(dir: string): Promise<DownloadJobRecord | null> {
  try {
    return asRecord(JSON.parse(await fs.readFile(path.join(dir, RECORD_FILE), 'utf8')));
  } catch {
    return null;
  }
}

async function recordFilesIntact(record: DownloadJobRecord): Promise<boolean> {
  const stat = await fs.stat(record.filePath);
  return stat.isFile() && stat.size === record.sizeBytes;
}

export type DownloadJobMatch = Pick<DownloadJobRecord, 'site' | 'videoId' | 'variant' | 'kind' | 'audio' | 'quality' | 'destination'> & {
  folder?: string;
};

export function downloadJobKey(r: Pick<DownloadJobRecord, 'site' | 'videoId' | 'variant' | 'kind' | 'audio'>): string {
  const key = [r.site ?? 'youtube', r.videoId, r.variant ?? '', r.kind ?? 'video'];
  return JSON.stringify(r.audio ? [...key, r.audio] : key);
}

function servesAnyDestination(record: DownloadJobRecord): boolean {
  return record.anyDestination === true || isChatDestination(record.destination);
}

function sameDownload(record: DownloadJobRecord, match: DownloadJobMatch): boolean {
  if (downloadJobKey(record) !== downloadJobKey(match)) return false;
  if (record.quality !== match.quality) return false;
  if (record.destination !== match.destination && !servesAnyDestination(record)) return false;
  return match.folder === undefined || path.dirname(path.resolve(record.filePath)) === path.resolve(match.folder);
}

export async function findDownloadJob(
  match: DownloadJobMatch,
  now = Date.now(),
): Promise<{ dir: string; record: DownloadJobRecord } | null> {
  const root = downloadJobsRoot();
  const names = await fs.readdir(root).catch(() => [] as string[]);
  const keepMs = currentDownloadsKeepMs();
  const hits: Array<{ dir: string; record: DownloadJobRecord; at: number }> = [];
  for (const name of names) {
    const dir = path.join(root, name);
    try {
      const stat = await fs.stat(dir);
      if (!stat.isDirectory() || (keepMs !== null && now - stat.mtimeMs >= keepMs)) continue;
      const record = await readJobRecord(dir);
      if (!record || !sameDownload(record, match)) continue;
      if (!(await recordFilesIntact(record))) continue;
      hits.push({ dir, record, at: stat.mtimeMs });
    } catch {
    }
  }
  const best = hits.sort((a, b) => b.at - a.at)[0];
  if (!best) return null;
  const touched = new Date(now);
  await fs.utimes(best.dir, touched, touched).catch(() => {});
  const untouched = await isCachedDownload(best.record.filePath).catch(() => false);
  if (untouched) await recordDownloads([best.record.filePath], now).catch(() => {});
  return { dir: best.dir, record: best.record };
}
