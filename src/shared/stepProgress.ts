import { formatMegabytes } from './ytdl';
import type { DownloadKind } from './ytdl';
import { fillTemplate as fill } from './fillTemplate';

export type StepProgressPhase = 'working' | 'preview' | 'reading' | 'analyzing' | 'starting' | 'downloading' | 'processing' | 'sending';

export function phaseProgress(phase: StepProgressPhase, label = ''): StepProgress {
  return { phase, label, percent: null, downloadedBytes: 0, totalBytes: null, bytesPerSecond: null, etaSeconds: null };
}

export interface StepProgress {
  phase: StepProgressPhase;
  label: string;
  percent: number | null;
  downloadedBytes: number;
  totalBytes: number | null;
  bytesPerSecond: number | null;
  etaSeconds: number | null;
  kind?: DownloadKind;
}

export interface StepProgressText {
  title: string;
  detail: string;
}


export function formatEta(seconds: number, t: (key: string) => string): string {
  const s = Math.max(1, Math.round(seconds));
  if (s < 60) return fill(t('ytdl.progress.seconds'), { n: String(s) });
  const m = Math.floor(s / 60);
  if (m < 60) return fill(t('ytdl.progress.minutes'), { m: String(m), s: String(s % 60) });
  return fill(t('ytdl.progress.hours'), { h: String(Math.floor(m / 60)), m: String(m % 60) });
}

export function stepProgressText(p: StepProgress, t: (key: string) => string): StepProgressText {
  if (p.phase === 'working') return { title: t('ytdl.progress.working'), detail: '' };
  if (p.phase === 'preview') return { title: t('ytdl.progress.preview'), detail: '' };
  if (p.phase === 'analyzing') return { title: t('ytdl.progress.analyzing'), detail: '' };
  if (p.phase === 'reading') return { title: fill(t('ytdl.progress.reading'), { site: p.label }), detail: '' };
  if (p.phase === 'starting') return { title: fill(t('ytdl.progress.start'), { quality: p.label }), detail: '' };
  const audio = p.kind === 'audio';
  if (p.phase === 'processing') return { title: t(audio ? 'ytdl.progress.converting' : 'ytdl.progress.processing'), detail: '' };
  if (p.phase === 'sending') {
    const size = formatMegabytes(p.totalBytes ?? p.downloadedBytes);
    return { title: fill(t(audio ? 'ytdl.progress.sendingAudio' : 'ytdl.progress.sending'), { size }), detail: '' };
  }
  const parts = [
    p.totalBytes !== null
      ? fill(t('ytdl.progress.amount'), { done: formatMegabytes(p.downloadedBytes), total: formatMegabytes(p.totalBytes) })
      : formatMegabytes(p.downloadedBytes),
  ];
  if (p.bytesPerSecond !== null && p.bytesPerSecond > 0) {
    parts.push(fill(t('ytdl.progress.speed'), { speed: formatMegabytes(p.bytesPerSecond) }));
  }
  if (p.etaSeconds !== null) parts.push(fill(t('ytdl.progress.eta'), { time: formatEta(p.etaSeconds, t) }));
  return { title: fill(t('ytdl.progress.downloading'), { quality: p.label }), detail: parts.join(' · ') };
}

const BAR_CELLS = 12;

export function textProgressBar(percent: number): string {
  const clamped = Math.max(0, Math.min(100, percent));
  const filled = Math.round((clamped / 100) * BAR_CELLS);
  return `${'█'.repeat(filled)}${'░'.repeat(BAR_CELLS - filled)} ${Math.floor(clamped)}%`;
}

export function stepProgressMessage(p: StepProgress, t: (key: string) => string): string {
  const { title, detail } = stepProgressText(p, t);
  const lines = [title];
  if (p.phase === 'downloading' && p.percent !== null) lines.push(textProgressBar(p.percent));
  if (detail) lines.push(detail);
  return lines.join('\n');
}
