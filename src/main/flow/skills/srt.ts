import { decodeHtmlEntities } from '../../htmlEntities';
import { arr, num, obj, str } from './jsonPick';

export interface SubtitleCue {
  startMs: number;
  endMs: number;
  text: string;
}

const UNTIMED_CUE_MS = 2_000;
const HOLD_GAP_MS = 100;

export function cuesFromJson3(file: unknown): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  for (const event of arr(obj(file)?.events).map(obj)) {
    const segs = arr(event?.segs);
    if (!event || segs.length === 0) continue;
    const startMs = num(event.tStartMs);
    cues.push({ startMs, endMs: startMs + num(event.dDurationMs), text: segs.map((seg) => str(obj(seg)?.utf8)).join('') });
  }
  return cues;
}

export function cuesFromBilibili(file: unknown): SubtitleCue[] {
  return arr(obj(file)?.body).map(obj).flatMap((line) => line
    ? [{ startMs: Math.round(num(line.from) * 1_000), endMs: Math.round(num(line.to) * 1_000), text: str(line.content) }]
    : []);
}

function vttTime(text: string): number {
  const found = /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{3})$/.exec(text.trim());
  if (!found) return Number.NaN;
  const [, hours = '0', minutes, seconds, ms] = found;
  return ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1_000 + Number(ms);
}

function vttText(lines: readonly string[]): string {
  return lines.map((line) => decodeHtmlEntities(line.replace(/<[^>]*>/g, ''))).join('\n');
}

export function cuesFromVtt(text: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  const blocks = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.replace(/^\n+|\n+$/g, '').split('\n');
    const timing = lines.findIndex((line) => line.includes('-->'));
    if (timing < 0 || timing > 1) continue;
    const [start = '', rest = ''] = lines[timing].split('-->');
    const startMs = vttTime(start);
    const endMs = vttTime(rest.trim().split(/\s+/)[0] ?? '');
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
    cues.push({ startMs, endMs, text: vttText(lines.slice(timing + 1)) });
  }
  return cues;
}

function cleanText(raw: string): string {
  return raw.replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t ]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

export function normalizeCues(raw: readonly SubtitleCue[]): SubtitleCue[] {
  const cues = raw
    .filter((cue) => Number.isFinite(cue.startMs) && Number.isFinite(cue.endMs))
    .map((cue) => ({ startMs: Math.max(0, Math.round(cue.startMs)), endMs: Math.round(cue.endMs), text: cleanText(cue.text) }))
    .filter((cue) => cue.text)
    .sort((a, b) => a.startMs - b.startMs);
  const merged: SubtitleCue[] = [];
  for (const cue of cues) {
    const last = merged.at(-1);
    const shown = last ? last.text.split('\n') : [];
    const together = last !== undefined && cue.startMs === last.startMs;
    const touching = last !== undefined && cue.startMs <= last.endMs + HOLD_GAP_MS;
    const lines = together || touching ? cue.text.split('\n').filter((line) => !shown.includes(line)) : cue.text.split('\n');
    if (last && (together || lines.length === 0)) {
      if (lines.length > 0) last.text = [...shown, ...lines].join('\n');
      last.endMs = Math.max(last.endMs, cue.endMs);
      continue;
    }
    merged.push({ ...cue, text: lines.join('\n') });
  }
  return merged.map((cue, index) => {
    const next = merged[index + 1];
    const endMs = cue.endMs > cue.startMs ? cue.endMs : cue.startMs + UNTIMED_CUE_MS;
    return { ...cue, endMs: next && endMs > next.startMs ? next.startMs : endMs };
  });
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

export function formatSrtTime(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor(total / 60_000) % 60;
  const seconds = Math.floor(total / 1_000) % 60;
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)},${pad(total % 1_000, 3)}`;
}

export function buildSrt(raw: readonly SubtitleCue[]): string {
  const cues = normalizeCues(raw);
  if (cues.length === 0) return '';
  const blocks = cues.map((cue, index) => [
    String(index + 1),
    `${formatSrtTime(cue.startMs)} --> ${formatSrtTime(cue.endMs)}`,
    ...cue.text.split('\n'),
  ].join('\r\n'));
  return `﻿${blocks.join('\r\n\r\n')}\r\n`;
}
