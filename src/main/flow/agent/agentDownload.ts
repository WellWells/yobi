import type { SkillType } from '../../../shared/types';
import { matchPostLink, matchVideoRef } from '../../../shared/linkSites/rows';

export type AgentDownloadPlan =
  | { tool: Extract<SkillType, 'youtube_download' | 'x_media'>; config: Record<string, string> }
  | { error: string };

export function planAgentDownload(config: Record<string, string>): AgentDownloadPlan {
  const url = (config.url ?? '').trim();
  const quality = (config.quality ?? '').trim().toLowerCase();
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

export const NO_POST_MEDIA = 'ERROR: That post has no photos or videos to save.';
