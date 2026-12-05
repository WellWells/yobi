import type { YtdlChoice } from '../../shared/ytdl';

export interface StreamRendition {
  width?: number;
  height?: number;
  bandwidth: number;
  frameRate?: number;
  codecs: string | readonly string[];
}

const AUDIO_CODEC = /^(mp4a|ac-3|ec-3|opus|flac|mp3|vorbis)/i;

function codecList(codecs: string | readonly string[]): string[] {
  return (typeof codecs === 'string' ? codecs.split(',') : [...codecs]).map((c) => c.trim()).filter(Boolean);
}

export function isH264(codecs: string | readonly string[]): boolean {
  const video = codecList(codecs).find((c) => !AUDIO_CODEC.test(c));
  return video !== undefined && /^avc[13]\./i.test(video);
}

export function isAac(codecs: string | readonly string[]): boolean {
  return codecList(codecs).some((c) => /^mp4a\.40\./i.test(c));
}

export function estimateBytes(bandwidthBps: number, durationS: number): number | null {
  return bandwidthBps > 0 && durationS > 0 ? Math.round((bandwidthBps * durationS) / 8) : null;
}

export function shortSide(rendition: Pick<StreamRendition, 'width' | 'height'>): number | null {
  const sides = [rendition.width, rendition.height].filter((n): n is number => typeof n === 'number' && n > 0);
  return sides.length > 0 ? Math.min(...sides) : null;
}

const SMALL_LINES = 360;

function byQuality<T extends StreamRendition>(videos: readonly T[]): Map<number, T> {
  const best = new Map<number, T>();
  for (const video of videos) {
    const lines = shortSide(video);
    if (lines === null || !isH264(video.codecs)) continue;
    const held = best.get(lines);
    if (!held || video.bandwidth > held.bandwidth) best.set(lines, video);
  }
  return best;
}

export function renditionChoices(
  videos: readonly StreamRendition[],
  audioBandwidthBps: number,
  durationS: number,
  options: { includeSmall?: boolean; aac?: boolean } = {},
): YtdlChoice[] {
  const choices: YtdlChoice[] = [...byQuality(videos)].map(([lines, video]) => ({
    quality: lines,
    label: (video.frameRate ?? 0) > 30 ? `${lines}p${Math.round(video.frameRate ?? 0)}` : `${lines}p`,
    sizeBytes: estimateBytes(video.bandwidth + Math.max(0, audioBandwidthBps), durationS),
    portrait: (video.height ?? 0) > (video.width ?? 0),
    telegramPlayable: options.aac ?? true,
  }));
  choices.sort((a, b) => a.quality - b.quality);
  if (options.includeSmall) return choices;
  const large = choices.filter((c) => c.quality >= SMALL_LINES);
  return large.length > 0 ? large : choices;
}

export function renditionFor<T extends StreamRendition>(videos: readonly T[], pick: number | 'best'): T | null {
  const qualities = byQuality(videos);
  if (pick !== 'best') return qualities.get(pick) ?? null;
  const top = Math.max(...qualities.keys());
  return qualities.get(top) ?? null;
}

export function bestAacAudio<T extends { bandwidth: number; codecs: string | readonly string[]; channels?: number }>(audios: readonly T[]): T | null {
  const aac = audios.filter((a) => isAac(a.codecs));
  const stereo = aac.filter((a) => (a.channels ?? 2) <= 2);
  const pool = stereo.length > 0 ? stereo : aac;
  return [...pool].sort((a, b) => b.bandwidth - a.bandwidth)[0] ?? null;
}
