import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { sendLog } from '../../helpers';
import { getLangCache, t } from '../../i18n';
import { createYtdlJobDir, removeYtdlJobDir } from '../../youtubeDownload';
import { isChatDestination, safeVideoFileName } from '../../../shared/ytdl';
import type { YtdlDestination } from '../../../shared/ytdl';
import { siteLabel } from '../../../shared/linkSites/rows';
import { FlowUserError } from '../userError';
import { saveIntoFolder } from './savedDownloads';
import { buildSrt } from './srt';
import type { TimedSubtitles, VideoInfo } from './videoSiteTypes';

export interface SubtitlesTarget {
  folder: string;
  destination: YtdlDestination;
  showPath: boolean;
}

export async function readVideoSubtitles(info: VideoInfo, signal?: AbortSignal, language = ''): Promise<TimedSubtitles> {
  const site = siteLabel(info.ref.site);
  if (!info.subtitles) {
    if (info.summaryNeedsSignIn) {
      throw new FlowUserError('flow.error.videoSubtitlesNeedSignIn', { site }, `${site} gives subtitles only to a signed-in account`);
    }
    if (info.subtitlesUnread) {
      throw new FlowUserError('flow.error.subtitlesUnreadable', { site }, `${site} could not tell this time whether the video has subtitles`);
    }
    throw new FlowUserError('flow.error.videoNoSubtitles', {}, `This ${site} video has no subtitles`);
  }
  return info.subtitles(signal, language);
}

function subtitlesFileName(title: string, language: string, chosen: boolean): string {
  const tag = chosen ? language.replace(/[^a-z\d-]/gi, '') : '';
  const name = safeVideoFileName(title, 'srt');
  return tag ? `${name.slice(0, -'.srt'.length)}.${tag}.srt` : name;
}

export async function saveSubtitles(info: VideoInfo, subtitles: TimedSubtitles, target: SubtitlesTarget): Promise<string> {
  const label = siteLabel(info.ref.site);
  const text = buildSrt(subtitles.cues);
  if (!text) throw new FlowUserError('flow.error.videoNoSubtitles', {}, `The ${label} subtitles (${subtitles.language}) have no words`);
  const fileName = subtitlesFileName(info.title, subtitles.language, info.subtitleLanguages !== undefined);
  const jobDir = await createYtdlJobDir();
  let finalPath: string;
  try {
    const written = path.join(jobDir, fileName);
    await fs.writeFile(written, text, 'utf8');
    finalPath = await saveIntoFolder(written, target.folder, fileName);
  } finally {
    await removeYtdlJobDir(jobDir).catch(() => {});
  }
  const sizeBytes = Buffer.byteLength(text, 'utf8');
  sendLog(`💬 [${label}] Saved ${finalPath} (${subtitles.language}${subtitles.auto ? ', automatic' : ''})`);
  const handedOver = isChatDestination(target.destination);
  return JSON.stringify({
    output: finalPath,
    kind: 'subtitles',
    title: info.title,
    quality: 'srt',
    sizeMb: (sizeBytes / 1_000_000).toFixed(1),
    fileName: path.basename(finalPath),
    savedLocally: handedOver ? '0' : '1',
    summary: subtitlesSummary(info.title, finalPath, handedOver, target.showPath),
  });
}

function subtitlesSummary(title: string, filePath: string, handedOver: boolean, showPath: boolean): string {
  const strings = getLangCache();
  if (handedOver) return t(strings, 'ytdl.summary.subtitlesReady', { title });
  if (!showPath) return t(strings, 'ytdl.summary.subtitlesSavedNoPath');
  const file = filePath.includes('`') ? filePath : `\`${filePath}\``;
  return t(strings, 'ytdl.summary.subtitlesSaved', { file });
}
