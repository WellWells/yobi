import { siteLabel } from '../../shared/linkSites/rows';
import { markSiteChanged, siteChangedAt } from '../../shared/linkSites/siteChanged';
import type { LinkSiteId } from '../../shared/linkSites/types';
import type { YtdlFailureCategory } from '../../shared/ytdl';
import { sendLog } from '../helpers';
import { checkYtdlUpdate } from '../youtubeDownload/toolInstaller';
import type { YtdlUpdateResult } from '../youtubeDownload/toolInstaller';
import { getYtdlToolsState, updateYtdlState } from '../youtubeDownload/toolState';
import { YtdlError } from '../youtubeDownload/ytdlErrors';
import { runYtdlpDownload, withDownloadSlot } from './ytdlpInvoke';
import type { YtdlpDownloadResult, YtdlpDownloadRun } from './ytdlpInvoke';

export const SITE_CHANGED: YtdlFailureCategory = 'youtubeChanged';

export interface DownloadVideoDeps {
  checkUpdate: (options: { force?: boolean }) => Promise<YtdlUpdateResult>;
  log: (message: string) => void;
}

function defaultDeps(): DownloadVideoDeps {
  return { checkUpdate: checkYtdlUpdate, log: sendLog };
}

let deps: DownloadVideoDeps = defaultDeps();

export function setDownloadVideoDeps(partial: Partial<DownloadVideoDeps> | null): void {
  deps = partial ? { ...defaultDeps(), ...partial } : defaultDeps();
}

export interface SiteDownloadHooks {
  classify?: YtdlpDownloadRun['classify'];
  mask?: YtdlpDownloadRun['mask'];
  refreshBlocked?: (signal?: AbortSignal) => Promise<BlockedRefresh>;
}

export type BlockedRefresh = boolean | { extraArgs: readonly string[] };

export type VideoDownloadOptions = Omit<YtdlpDownloadRun, 'label'> & SiteDownloadHooks & {
  pausable?: boolean;
};

async function recordFailure(site: LinkSiteId, category: YtdlFailureCategory, siteChanged = false): Promise<void> {
  const at = new Date().toISOString();
  await updateYtdlState((s) => {
    s.lastFailure = { category, at, site };
    if (siteChanged) markSiteChanged(s, site, at);
  }).catch((err) => deps.log(`[Ytdl] could not record the failure: ${err instanceof Error ? err.message : String(err)}`));
}

export async function clearLastFailure(): Promise<void> {
  if (!getYtdlToolsState().lastFailure) return;
  await updateYtdlState((s) => {
    s.lastFailure = undefined;
  }).catch((err) => deps.log(`[Ytdl] could not clear the last failure: ${err instanceof Error ? err.message : String(err)}`));
}

async function downloadWithRetries(site: LinkSiteId, label: string, options: VideoDownloadOptions): Promise<YtdlpDownloadResult> {
  const { refreshBlocked, pausable = true, ...first } = options;
  let run = first;
  let networkRetried = false;
  let updated = false;
  let refreshed = false;
  for (;;) {
    try {
      const result = await runYtdlpDownload({ ...run, label });
      await clearLastFailure();
      return result;
    } catch (err) {
      if (!(err instanceof YtdlError)) throw err;
      deps.log(`[Ytdl] ${label} download failed (${err.category}): ${err.stderrTail || err.message}`);
      if (err.category === 'network' && !networkRetried) {
        networkRetried = true;
        continue;
      }
      if (err.category === 'blocked' && refreshBlocked && !refreshed) {
        refreshed = true;
        const refresh = await refreshBlocked(run.signal);
        if (refresh !== false) {
          if (refresh === true) {
            deps.log(`[Ytdl] retrying ${label} after refreshing its page`);
          } else {
            const { siteArgs } = first;
            run = { ...first, siteArgs: () => [...siteArgs(), ...refresh.extraArgs] };
            deps.log(`[Ytdl] retrying ${label} with the session Yobi's own read was given`);
          }
          continue;
        }
      }
      if (err.category === SITE_CHANGED && !updated) {
        const check = await deps.checkUpdate({ force: true }).catch(() => ({ updated: false }) as YtdlUpdateResult);
        if (check.updated) {
          updated = true;
          deps.log(`[Ytdl] retrying with yt-dlp ${check.version ?? ''}`);
          continue;
        }
        await recordFailure(site, SITE_CHANGED, pausable && getYtdlToolsState().status !== 'custom');
        throw err;
      }
      await recordFailure(site, err.category);
      throw err;
    }
  }
}

export async function downloadVideo(site: LinkSiteId, options: VideoDownloadOptions): Promise<YtdlpDownloadResult> {
  const label = siteLabel(site);
  const state = getYtdlToolsState();
  if (state.status !== 'ready' && state.status !== 'custom') throw new YtdlError('other', 'tools not ready');
  if (options.pausable !== false && siteChangedAt(state, site)) {
    throw new YtdlError(SITE_CHANGED, `waiting for a yt-dlp that handles the latest ${label} change`);
  }
  return withDownloadSlot(label, options.signal, () => downloadWithRetries(site, label, options));
}
