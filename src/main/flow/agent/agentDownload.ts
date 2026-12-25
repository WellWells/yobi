import * as path from 'node:path';
import type { SkillType } from '../../../shared/types';
import { matchPostLink, matchVideoRef, videoHasSubtitles } from '../../../shared/linkSites/rows';
import { MEDIA_EXTENSIONS } from '../../convert/media';

export type AgentDownloadPlan =
  | { tool: Extract<SkillType, 'youtube_download' | 'x_media'>; config: Record<string, string> }
  | { error: string; fileHere?: true };

const STARTS_WITH_HOST = /^[\w-]+(?:\.[\w-]+)+\//;

function isMediaFileHere(url: string): boolean {
  return !url.includes('://') && !STARTS_WITH_HOST.test(url) && MEDIA_EXTENSIONS.has(path.win32.extname(url).toLowerCase());
}

export function planAgentDownload(config: Record<string, string>, converts: boolean): AgentDownloadPlan {
  const url = (config.url ?? '').trim();
  const quality = (config.quality ?? '').trim().toLowerCase();
  if (isMediaFileHere(url)) {
    const next = converts ? ' Its sound as an MP3, its subtitles as an .srt, or subtitles put into it: "export_file", with its path in "file".' : '';
    return { error: `"${path.win32.basename(url)}" is a file on this computer, not a link.${next}`, fileHere: true };
  }
  if (matchVideoRef(url)) return { tool: 'youtube_download', config: { url, quality: config.quality ?? '', destination: 'local', folder: '' } };
  const post = matchPostLink(url);
  if (!post) return { tool: 'youtube_download', config: { url, quality: config.quality ?? '', destination: 'local', folder: '' } };
  if (quality === 'srt') return { error: 'A post link has no subtitle file. Use "quality" "best" for its photos and videos, or "mp3" for its sound.' };
  return {
    tool: 'x_media',
    config: {
      input: post.ref.url,
      destination: 'local',
      folder: '',
      reader: '',
      emitFailFlag: 'false',
      ...(quality === 'mp3' ? { audio: 'mp3' } : {}),
    },
  };
}

export function subtitlesNext(url: string, kind: string | undefined, converts: boolean, translator?: string): string {
  if (kind === 'subtitles') {
    return [
      translator ? ` In another language: "translate_subtitle" of "${translator}" takes this path and translates all of it, time codes kept; never paste its lines.` : '',
      converts ? ' "export_file" puts a subtitle file into its video.' : '',
    ].join('');
  }
  const video = kind === 'video' ? matchVideoRef(url.trim()) : null;
  if (!video || !videoHasSubtitles(video.site)) return '';
  return ` If its subtitles were asked for too: "quality" "srt" with the same link saves them with their time codes${converts ? ', and "export_file" puts them into the video' : ''}.`;
}

export const NO_POST_MEDIA = 'ERROR: That post has no photos or videos to save.';
