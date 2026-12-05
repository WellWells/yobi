import type { YtdlDestination } from '../../shared/ytdl';
import { downloadVideo, setDownloadVideoDeps } from '../downloader/downloadVideo';
import { setYtdlpInvokeDeps } from '../downloader/ytdlpInvoke';
import type { YtdlpDownloadResult, YtdlpInvokeDeps } from '../downloader/ytdlpInvoke';
import type { YtdlUpdateResult } from './toolInstaller';
import { youtubeSiteArgs } from './ytdlArgs';
import type { YtdlProgressLine } from './ytdlArgs';

export { probeMedia } from '../downloader/ytdlpInvoke';
export type { MediaProbe } from '../downloader/ytdlpInvoke';

export interface YtdlRunnerDeps extends YtdlpInvokeDeps {
  checkUpdate: (options: { force?: boolean }) => Promise<YtdlUpdateResult>;
}

export function setYtdlRunnerDeps(partial: Partial<YtdlRunnerDeps> | null): void {
  if (!partial) {
    setDownloadVideoDeps(null);
    setYtdlpInvokeDeps(null);
    return;
  }
  const { checkUpdate, ...invoke } = partial;
  setDownloadVideoDeps({
    ...(checkUpdate ? { checkUpdate } : {}),
    ...(invoke.log ? { log: invoke.log } : {}),
  });
  setYtdlpInvokeDeps(invoke);
}

interface YtdlDownloadOptions {
  url: string;
  quality: number | 'best';
  destination: YtdlDestination;
  jobDir: string;
  signal?: AbortSignal;
  onProgress?: (progress: YtdlProgressLine) => void;
  onPostprocess?: () => void;
  onLog?: (line: string) => void;
}

export type YtdlDownloadResult = YtdlpDownloadResult;

export function downloadYoutubeVideo(options: YtdlDownloadOptions): Promise<YtdlDownloadResult> {
  return downloadVideo('youtube', {
    url: options.url,
    siteArgs: () => youtubeSiteArgs(options.url, options.quality, options.destination),
    jobDir: options.jobDir,
    signal: options.signal,
    onProgress: options.onProgress,
    onPostprocess: options.onPostprocess,
    onLog: options.onLog,
  });
}
