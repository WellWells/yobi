import * as fs from 'node:fs/promises';
import type { FetchLimit } from './streamTypes';

export const SPACE_FACTOR = 2.5;

export const STREAM_SLACK = 1.25;

export async function freeDiskBytes(dir: string): Promise<number | null> {
  try {
    const stats = await fs.statfs(dir);
    return stats.bavail * stats.bsize;
  } catch {
    return null;
  }
}

export function streamCapBytes(limitBytes: number): number {
  return Math.ceil(limitBytes * STREAM_SLACK);
}

export function pickFetchLimit(capBytes: number | null, diskBytes: number | null): FetchLimit | null {
  if (diskBytes !== null && (capBytes === null || diskBytes < capBytes)) return { bytes: diskBytes, disk: true };
  return capBytes === null ? null : { bytes: capBytes, disk: false };
}

export async function fetchLimitFor(dir: string, capBytes: number | null): Promise<FetchLimit | null> {
  const free = await freeDiskBytes(dir);
  return pickFetchLimit(capBytes, free === null ? null : Math.floor(free / SPACE_FACTOR));
}
