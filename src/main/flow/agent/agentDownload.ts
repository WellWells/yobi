import type { SkillType } from '../../../shared/types';
import { matchPostLink, matchVideoRef } from '../../../shared/linkSites/rows';

/**
 * What one agent `youtube_download` call really runs. A video link goes to the video downloader; a
 * post link (any post row: X, Instagram, Bluesky, PTT…) goes to the post-media saver, so the one
 * tool saves what any link the app reads holds. Destination and folder are pinned here, after
 * validation, so a file always lands in the workspace folder and never in a chat or a folder the
 * model named.
 */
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
      // Only the link: words beside it would make the step answer about the post instead of saving it.
      input: post.ref.url,
      destination: 'local',
      folder: '',
      reader: '',
      emitFailFlag: 'false',
      ...(quality === 'mp3' ? { audio: 'mp3' } : {}),
    },
  };
}

/** A post with nothing to save: said plainly, so the model does not report a file it never got. */
export const NO_POST_MEDIA = 'ERROR: That post has no photos or videos to save.';
