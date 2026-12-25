import { ensureHttpScheme } from '../../urlParser';
import {
  extractYoutubeVideoId,
  fetchYoutubeVideo,
  youtubeThumbnailUrl,
  type YoutubeVideoResult,
} from '../../youtubeTranscript';
import { sendLog } from '../../helpers';
import { getByokLabel } from '../../providers/byokClient';
import { transcribeYoutubeVideo } from '../../providers/geminiVideo';
import { matchVideoRef, siteLabel } from '../../../shared/linkSites/rows';
import { PLAYLIST_KIND, SEARCH_KIND } from '../../../shared/linkSites/types';
import type { VideoRef } from '../../../shared/linkSites/types';
import { FlowUserError } from '../userError';
import { readAccessOf } from './readAccess';
import type { SignInUse } from './readAccess';
import { VIDEO_SITES } from './videoSites';

export function buildYoutubeEnvelope(result: YoutubeVideoResult & { unread?: boolean }, image = '', note = ''): string {
  return JSON.stringify({
    transcript: result.transcript,
    title: result.title,
    isFailed: result.ok ? '0' : '1',
    image,
    ...(note ? { note: `\n\n${note}` } : {}),
    ...(result.unread ? { unread: '1' } : {}),
  });
}

async function transcribeWithoutCaptions(
  fallbackUrl: string,
  videoId: string,
  captions: YoutubeVideoResult,
  signal: AbortSignal | undefined,
): Promise<YoutubeVideoResult | null> {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const label = getByokLabel(fallbackUrl);
  sendLog(`🎞️ [Flow] YouTube: no captions — asking ${label} to transcribe the video itself: ${watchUrl}`);
  const startedAt = Date.now();
  try {
    const reading = await transcribeYoutubeVideo(fallbackUrl, watchUrl, signal);
    const seconds = ((Date.now() - startedAt) / 1_000).toFixed(1);
    const tokens = reading.usage ? `, ${reading.usage.input} in / ${reading.usage.output} out tokens` : '';
    sendLog(`✅ [Flow] YouTube: Gemini transcript — ${reading.text.length} chars in ${seconds}s via "${reading.keyLabel}"${tokens} (isFailed=0)`);
    return { title: captions.title, transcript: reading.text, ok: true };
  } catch (err) {
    signal?.throwIfAborted();
    const seconds = ((Date.now() - startedAt) / 1_000).toFixed(1);
    const message = err instanceof Error ? err.message : String(err);
    sendLog(`❌ [Flow] YouTube: ${label} could not transcribe it either after ${seconds}s — ${message} (isFailed=1)`);
    return null;
  }
}

function otherVideoSite(url: string): VideoRef | null {
  const ref = matchVideoRef(url);
  return ref && ref.site !== 'youtube' && ref.kind !== PLAYLIST_KIND && ref.kind !== SEARCH_KIND ? ref : null;
}

async function siteTranscript(
  ref: VideoRef,
  signal: AbortSignal | undefined,
  signIn: SignInUse,
  viewerWords: boolean,
): Promise<{ result: YoutubeVideoResult; note: string }> {
  const site = VIDEO_SITES[ref.site];
  const words = site.transcript ? await site.transcript(ref, signal, { signIn }, { viewerWords }) : null;
  signal?.throwIfAborted();
  const transcript = typeof words === 'string' ? words : words?.text ?? '';
  const note = words !== null && typeof words === 'object' ? words.note : '';
  const found = note ? `no words of the video's own — ${transcript.length} chars of what viewers wrote` : `transcript fetched — ${transcript.length} chars`;
  sendLog(`▶️ [Flow] ${siteLabel(ref.site)}: ${transcript ? found : 'no transcript available'}`);
  return { result: { title: '', transcript, ok: Boolean(transcript) }, note: transcript ? note : '' };
}

export async function execYoutube(config: Record<string, string>, signal?: AbortSignal): Promise<string> {
  const other = otherVideoSite(ensureHttpScheme(config.url ?? ''));
  const { result, image, note } = other
    ? { ...(await siteTranscript(other, signal, readAccessOf(config).signIn, config.viewerWords === 'true')), image: '' }
    : { ...(await youtubeTranscript(config, signal)), note: '' };
  if (config.requireTranscript === 'true' && !(result.ok && result.transcript.trim())) {
    throw new FlowUserError('flow.error.videoNoCaptions', {}, 'The video has no captions or transcript to summarize');
  }
  return buildYoutubeEnvelope(result, image, note);
}

async function youtubeTranscript(
  config: Record<string, string>,
  signal: AbortSignal | undefined,
): Promise<{ result: YoutubeVideoResult & { unread?: boolean }; image: string }> {
  const url = ensureHttpScheme(config.url ?? '');
  if (!url) {
    sendLog('▶️ [Flow] YouTube: no URL provided (isFailed=1)');
    return { result: { title: '', transcript: '', ok: false }, image: '' };
  }

  const image = youtubeThumbnailUrl(url);

  sendLog(`▶️ [Flow] YouTube step — fetching transcript: ${url}`);
  const result = await fetchYoutubeVideo(url, {
    onLog: (message) => sendLog(`📺 [Flow] ${message}`),
    show: process.env.YOBI_YT_DEBUG === '1',
  }).catch(
    (): YoutubeVideoResult => ({ title: '', transcript: '', ok: false }),
  );

  if (result.ok) {
    sendLog(`✅ [Flow] YouTube: transcript fetched — ${result.transcript.length} chars (${result.title || 'untitled'}, isFailed=0)`);
    return { result, image };
  }

  const unread = { ...result, unread: !result.hasNone };
  const titleNote = result.title ? ` — "${result.title}"` : '';
  const fallbackUrl = config.fallbackProvider?.trim() ?? '';
  const videoId = extractYoutubeVideoId(url);
  if (!fallbackUrl || !videoId) {
    sendLog(`▶️ [Flow] YouTube: no transcript available${titleNote} (isFailed=1)`);
    return { result: videoId ? unread : result, image };
  }

  sendLog(`▶️ [Flow] YouTube: no captions${titleNote}`);
  const fromVideo = await transcribeWithoutCaptions(fallbackUrl, videoId, result, signal);
  return { result: fromVideo ?? unread, image };
}
