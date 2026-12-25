import { INDEX_LINE, type CompareLine, type Comparison } from '../../../../shared/stockCompare';
import { percentText } from '../../../../shared/stockChartLabels';
import { dateTicks, DIGIT, linePath, n1, niceTicks, textWidth, type StockTick } from './stockPlotLayout';

export const lineStyle = (line: CompareLine): string => (line.id === INDEX_LINE ? 'market' : `slot${line.slot ?? 0}`);

export interface CompareEnd { id: string; style: string; text: string; lineY: number; y: number }

export interface ComparePlotLayout {
  width: number;
  height: number;
  fontSize: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  ticks: StockTick[];
  zero: number;
  dateTicks: StockTick[];
  paths: { id: string; style: string; d: string }[];
  ends: CompareEnd[];
  x: (index: number) => number;
  y: (pct: number) => number;
  indexAt: (x: number) => number;
}

function spread(ends: CompareEnd[], gap: number, top: number, bottom: number): CompareEnd[] {
  const sorted = [...ends].sort((a, b) => a.y - b.y);
  sorted.forEach((end, i) => { end.y = Math.max(end.y, i === 0 ? top : sorted[i - 1].y + gap); });
  for (let i = sorted.length - 1; i >= 0; i -= 1) sorted[i].y = Math.min(sorted[i].y, i === sorted.length - 1 ? bottom : sorted[i + 1].y - gap);
  return sorted;
}

export function comparePlotLayout(args: {
  comparison: Comparison; hidden: readonly string[]; nameOf: (line: CompareLine) => string; width: number; height: number; fontSize: number;
}): ComparePlotLayout {
  const { comparison: { days, lines }, hidden, nameOf, width, height, fontSize } = args;
  const drawn = lines.filter((line) => !hidden.includes(line.id));
  const all = [0, ...drawn.flatMap((line) => line.values.filter((value) => value !== null))];
  let [low, high] = [Math.min(...all), Math.max(...all)];
  const pad = (high - low) * 0.06 || 1;
  [low, high] = [low - pad, high + pad];

  const { values, step } = niceTicks(low, high, Math.max(3, Math.round(height / 85)));
  const decimals = (String(Number(step.toPrecision(6))).split('.')[1] ?? '').length;
  const tickText = (value: number): string => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(decimals)}%`;
  const labels = drawn.map((line) => ({ line, text: `${nameOf(line)} ${percentText(line.changePct)}` }));
  const left = Math.ceil(Math.max(0, ...values.map((value) => tickText(value).length)) * fontSize * DIGIT) + 8;
  const right = width - Math.ceil(Math.max(0, ...labels.map(({ text }) => textWidth(text, fontSize)))) - 18;
  const [top, bottom] = [fontSize * 0.8, height - fontSize * 1.5 - 4];
  const slot = (right - left) / days.length;
  const x = (i: number): number => left + slot * (i + 0.5);
  const y = (pct: number): number => bottom - ((pct - low) / (high - low)) * (bottom - top);

  const ends = labels.map(({ line, text }): CompareEnd => ({ id: line.id, style: lineStyle(line), text, lineY: y(line.changePct), y: y(line.changePct) }));
  return {
    width, height, fontSize, left, right, top, bottom, x, y,
    zero: y(0),
    ticks: values.map((value) => ({ at: y(value), label: tickText(value) })),
    dateTicks: dateTicks(days.map((date) => ({ date })), x, left, right, fontSize),
    paths: drawn.map((line) => ({ id: line.id, style: lineStyle(line), d: linePath(line.values, x, y) })),
    ends: spread(ends, fontSize * 1.35, top, bottom),
    indexAt: (at) => Math.max(0, Math.min(days.length - 1, Math.floor((at - left) / slot))),
  };
}

export const leader = (layout: ComparePlotLayout, end: CompareEnd): string => `M${n1(layout.right + 1)} ${n1(end.lineY)}L${n1(layout.right + 10)} ${n1(end.y)}`;
