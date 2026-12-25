import { askYoutubePlayer } from '../../youtubePlayer';
import { extractYoutubeVideoId } from '../../youtubeTranscript';

export const CAPTIONS_WAIT_MS = 24 * 3_600_000;

interface PlayerAnswer {
  captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: unknown[] } };
  playabilityStatus?: { status?: string };
  videoDetails?: { videoId?: string };
}

export async function hasCaptions(link: string, signal?: AbortSignal): Promise<boolean | null> {
  const videoId = extractYoutubeVideoId(link);
  if (!videoId) return null;
  try {
    const answer = JSON.parse(await askYoutubePlayer(videoId, signal)) as PlayerAnswer;
    if ((answer.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? []).length > 0) return true;
    return answer.videoDetails || answer.playabilityStatus?.status === 'LIVE_STREAM_OFFLINE' ? false : null;
  } catch {
    return null;
  }
}
