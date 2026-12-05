import type { LinkSiteId } from '../../shared/linkSites/types';

type DownloadSink = (site: LinkSiteId, outcome: 'success' | 'failure') => void;

let sink: DownloadSink | null = null;

export function setDownloadSink(next: DownloadSink | null): void {
  sink = next;
}

function stopped(err: unknown, signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true || (err instanceof Error && err.name === 'AbortError');
}

export function countDownloadFailure(site: LinkSiteId | null | undefined, err: unknown, signal?: AbortSignal): void {
  if (site && !stopped(err, signal)) sink?.(site, 'failure');
}

export async function countDownload<T>(
  site: LinkSiteId | null | undefined,
  signal: AbortSignal | undefined,
  work: () => Promise<T>,
  isUse: (result: T) => boolean = () => true,
): Promise<T> {
  let result: T;
  try {
    result = await work();
  } catch (err) {
    countDownloadFailure(site, err, signal);
    throw err;
  }
  if (site && isUse(result)) sink?.(site, 'success');
  return result;
}
