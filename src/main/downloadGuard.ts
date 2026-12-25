import type { Session } from 'electron';
import { SITE_PARTITIONS } from './siteAccounts';
import { READER_PARTITIONS } from './sitePage';
import { X_READER_PARTITION } from './xReaderPartition';
import { YOUTUBE_CLEARANCE_PARTITION } from './youtubeClearance';
import { LYRICS_VIEWER_PARTITION } from './lyrics/lyricsLinks';

export const PAGE_READER_PARTITIONS: readonly string[] = [...new Set([
  'persist:url-parser',
  'persist:browser-flow',
  'persist:youtube',
  YOUTUBE_CLEARANCE_PARTITION,
  'persist:gmaps',
  LYRICS_VIEWER_PARTITION,
  X_READER_PARTITION,
  ...SITE_PARTITIONS,
  ...READER_PARTITIONS,
])];

export function refusePageReaderDownloads(
  fromPartition: (partition: string) => Session,
  onLog: (message: string) => void,
): void {
  for (const partition of PAGE_READER_PARTITIONS) {
    fromPartition(partition).on('will-download', (event, item) => {
      event.preventDefault();
      onLog(`[download-guard] refused a download from ${hostOf(item.getURL())}`);
    });
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host || 'a page';
  } catch {
    return 'a page';
  }
}
