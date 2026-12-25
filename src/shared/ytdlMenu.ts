import type { FlowButton } from './types';
import { fillTemplate } from './fillTemplate';
import { DOWNLOAD_MENU } from './ytdlInput';
import { exceedsLimit, formatMegabytes } from './ytdlChoices';
import type { YtdlChoice, SizeLimit, YtdlAudioChoice } from './ytdlChoices';
import { MAX_FLOW_BUTTONS } from './flowButtonText';

export interface YtdlMenuLabels {
  analyze?: string;
  subtitles?: string;
  subtitleLanguages?: ReadonlyArray<{ label: string; language: string }>;
  seriesButtons?: readonly FlowButton[];
  openButton?: FlowButton;
  size: string;
  sizeSavedOnly: string;
  unknownSize: string;
}

function sizeText(choice: Pick<YtdlChoice, 'sizeBytes'>, sendLimitBytes: SizeLimit, labels: YtdlMenuLabels): string {
  const size = choice.sizeBytes === null ? labels.unknownSize : formatMegabytes(choice.sizeBytes);
  const template = exceedsLimit(choice, sendLimitBytes) ? labels.sizeSavedOnly : labels.size;
  return fillTemplate(template, { size });
}

function sizedLabel(
  choice: Pick<YtdlChoice, 'label' | 'sizeBytes'>,
  sendLimitBytes: SizeLimit,
  labels: YtdlMenuLabels,
): string {
  return `${choice.label} · ${sizeText(choice, sendLimitBytes, labels)}`;
}

export function ytdlSizeList(
  choices: readonly YtdlChoice[],
  audio: YtdlAudioChoice | null,
  sendLimitBytes: SizeLimit,
  labels: YtdlMenuLabels,
): string {
  const items: ReadonlyArray<Pick<YtdlChoice, 'label' | 'sizeBytes'>> = audio ? [...choices, audio] : choices;
  return items.map((c) => `${c.label} ${sizeText(c, sendLimitBytes, labels)}`).join(', ');
}

export function buildYtdlButtons(
  url: string,
  choices: readonly YtdlChoice[],
  sendLimitBytes: SizeLimit,
  labels: YtdlMenuLabels,
  downloadReady: boolean,
  audio: YtdlAudioChoice | null = null,
  compact = false,
): FlowButton[] {
  const head: FlowButton[] = labels.analyze === undefined ? [] : [{ label: labels.analyze, input: `${url} summary` }];
  const series = [...(labels.openButton ? [labels.openButton] : []), ...(labels.seriesButtons ?? [])];
  const room = MAX_FLOW_BUTTONS - head.length - series.length;
  const last = subtitleButtons(url, labels, room);
  if (!downloadReady) return startsGroups(compact, head, last, series);
  if (compact) {
    const actions: FlowButton[] = [...(audio ? [{ label: audio.label, input: `${url} mp3` }] : []), ...last];
    const qualities = choices
      .slice(0, Math.max(0, room - actions.length))
      .map((choice): FlowButton => ({ label: choice.label, input: `${url} ${choice.quality}` }));
    return startsGroups(true, head, actions, qualities, series);
  }
  const buttons: FlowButton[] = [];
  for (const choice of choices) {
    buttons.push({ label: sizedLabel(choice, sendLimitBytes, labels), input: `${url} ${choice.quality}` });
  }
  const tail: FlowButton[] = audio ? [{ label: sizedLabel(audio, sendLimitBytes, labels), input: `${url} mp3` }, ...last] : last;
  return [...head, ...buttons.slice(0, Math.max(0, room - tail.length)), ...tail, ...series];
}

function subtitleButtons(url: string, labels: YtdlMenuLabels, room: number): FlowButton[] {
  if (labels.subtitleLanguages && labels.subtitleLanguages.length > 0) {
    return labels.subtitleLanguages.slice(0, Math.max(0, room)).map(({ label, language }) => ({ label, input: `${url} srt:${language}` }));
  }
  return labels.subtitles === undefined ? [] : [{ label: labels.subtitles, input: `${url} srt` }];
}

export function startsGroups(compact: boolean, ...groups: FlowButton[][]): FlowButton[] {
  const out: FlowButton[] = [];
  for (const group of groups) {
    group.forEach((button, i) => out.push(compact && i === 0 && out.length > 0 ? { ...button, rowStart: true } : button));
  }
  return out;
}

export function buildVideoEntryButtons(url: string, labels: { analyze?: string; download?: string }): FlowButton[] {
  return [
    ...(labels.analyze === undefined ? [] : [{ label: labels.analyze, input: `${url} summary` }]),
    ...(labels.download === undefined ? [] : [{ label: labels.download, input: `${url} ${DOWNLOAD_MENU}` }]),
  ];
}
