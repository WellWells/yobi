import {
  busyDays, dividendsShown, lastDayOf, weekNumber, weeksOf, type StockChartView, type StockDay, type StockLine, type TurnStockChart,
} from '../../../../shared/stockChart';
import { priceText, shownLines, volumeText } from '../../../../shared/stockChartLabels';

export interface StockTick { at: number; label: string }
export interface StockMark { x: number; y: number; text: string; labelX: number | null }

export interface StockPlotLayout {
  width: number;
  height: number;
  fontSize: number;
  left: number;
  right: number;
  slot: number;
  price: { top: number; bottom: number };
  volume: { top: number; bottom: number } | null;
  weekly: boolean;
  priceTicks: StockTick[];
  volumeTick: StockTick | null;
  dateTicks: StockTick[];
  last: StockTick | null;
  paths: {
    wicksUp: string; wicksDown: string; bodiesUp: string; bodiesDown: string; close: string;
    volumeUp: string; volumeDown: string; busyUp: string; busyDown: string;
    lines: { line: StockLine; d: string }[];
  };
  hollow: boolean;
  dividends: StockMark[];
  busy: StockMark[];
  x: (index: number) => number;
  y: (price: number) => number;
  indexAt: (x: number) => number;
}

const MIN_DAY_SLOT = 2.4;
const HOLLOW_BODY = 5;
export const DIGIT = 0.62;

export function niceTicks(low: number, high: number, count: number): { values: number[]; step: number } {
  const raw = (high - low) / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((nice) => nice * power >= raw) ?? 10) * power;
  const values: number[] = [];
  const from = Math.ceil(low / step);
  const lines = Number.isSafeInteger(from) ? Math.min(Math.floor(high / step) - from + 1, count * 3) : 0;
  for (let i = 0; i < lines; i += 1) values.push(Number(((from + i) * step).toPrecision(12)));
  return { values, step };
}

export const n1 = (value: number): string => String(Math.round(value * 10) / 10);

export function linePath(values: readonly (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = '';
  let open = false;
  values.forEach((value, i) => {
    if (value === null) { open = false; return; }
    d += `${open ? 'L' : 'M'}${n1(x(i))} ${n1(y(value))}`;
    open = true;
  });
  return d;
}

export const box = (x: number, y: number, w: number, h: number): string => `M${n1(x)} ${n1(y)}h${n1(w)}v${n1(h)}h${n1(-w)}z`;

export function indexAsPrice(shown: readonly StockDay[]): (number | null)[] {
  const base = shown.find((day) => day.index !== null);
  return shown.map((day) => (base?.index && day.index !== null ? (day.index / base.index) * base.close : null));
}

export function textWidth(text: string, fontSize: number): number {
  return [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2E7F ? 1 : DIGIT), 0) * fontSize;
}

export function dateTicks(shown: readonly { date: string }[], x: (i: number) => number, left: number, right: number, fontSize: number): StockTick[] {
  const long = shown.length > 45;
  const key = (day: { date: string }): string | number => (long ? day.date.slice(0, 7) : weekNumber(day.date));
  const label = (day: { date: string }): string => (long ? day.date.slice(0, 7) : day.date.slice(5)).replace('-', '/');
  const starts = shown.flatMap((day, i) => (i > 0 && key(day) !== key(shown[i - 1]) ? [i] : []));
  const half = (label(shown[0]).length * fontSize * DIGIT) / 2;
  const gap = half * 2 + fontSize * 1.6;
  const ticks: StockTick[] = [];
  for (const i of starts) {
    const at = x(i);
    const before = ticks.at(-1)?.at ?? Number.NEGATIVE_INFINITY;
    if (at - half >= left && at + half <= right && at - before >= gap) ticks.push({ at, label: label(shown[i]) });
  }
  return ticks;
}

export interface PickedFlag { x: number; left: number; width: number; text: string }

export function pickedFlags({ x, left, right, fontSize }: Pick<StockPlotLayout, 'x' | 'left' | 'right' | 'fontSize'>, shown: readonly { date: string }[], picked: readonly number[]): PickedFlag[] {
  const flags = picked.flatMap((index) => {
    const day = shown[index];
    if (!day) return [];
    const text = day.date.slice(5).replace('-', '/');
    const width = textWidth(text, fontSize) + fontSize * 0.7;
    return [{ x: x(index), left: Math.min(right - width, Math.max(left, x(index) - width / 2)), width, text }];
  }).sort((a, b) => a.x - b.x);
  const [first, second] = flags;
  if (!second) return flags;
  const overlap = first.left + first.width + 2 - second.left;
  if (overlap > 0) {
    first.left = Math.max(left, first.left - overlap / 2);
    second.left = Math.min(right - second.width, first.left + first.width + 2);
    first.left = Math.min(first.left, second.left - first.width - 2);
  }
  return flags;
}

export function stockPlotLayout(args: {
  chart: TurnStockChart; shown: readonly StockDay[]; view: StockChartView; width: number; height: number; fontSize: number;
  volumeText: string; dividendText: (cash: number) => string; busyText: (times: number) => string;
}): StockPlotLayout {
  const { chart, shown, view, width, height, fontSize } = args;
  const hasVolume = shown.some((day) => (day.lots ?? 0) > 0);
  const candles = view.style === 'candle';
  const lines = shownLines(view, shown);
  const valuesOf = (line: StockLine): (number | null)[] => (line === 'index' ? indexAsPrice(shown) : shown.map((day) => day[line]));
  const drawn = lines.map((line) => ({ line, values: valuesOf(line) }));

  const prices = [
    ...shown.flatMap((day) => (candles ? [day.high, day.low] : [day.close])),
    ...drawn.flatMap(({ values }) => values.filter((value) => value !== null)),
  ];
  let [low, high] = [Math.min(...prices), Math.max(...prices)];
  const pad = (high - low) * 0.05 || high * 0.01;
  [low, high] = [low - pad, high + pad];

  const maxLots = Math.max(1, ...shown.map((day) => day.lots ?? 0));
  const { values: tickPrices, step } = niceTicks(low, high, Math.max(3, Math.round(height / 85)));
  const tickDecimals = (String(Number(step.toPrecision(6))).split('.')[1] ?? '').length;
  const volumeNice = niceTicks(0, maxLots, 2).values.at(-1) ?? 0;
  const end = shown[shown.length - 1];
  const lastText = end.date === lastDayOf(chart) ? priceText(end.close, chart.d) : '';
  const widest = Math.max(lastText.length, ...tickPrices.map((value) => priceText(value, tickDecimals).length), hasVolume ? volumeText(chart, volumeNice).length : 0);
  const left = 1;
  const right = width - Math.ceil(widest * fontSize * DIGIT) - 10;
  const slot = (right - left) / shown.length;

  const line = fontSize * 1.5;
  const axisTop = height - line;
  const price = { top: 4, bottom: hasVolume ? Math.round(axisTop * 0.72) : axisTop - 4 };
  const volume = hasVolume ? { top: price.bottom + line * 2, bottom: axisTop - 4 } : null;

  const x = (i: number): number => left + slot * (i + 0.5);
  const y = (value: number): number => price.bottom - ((value - low) / (high - low)) * (price.bottom - price.top);
  const volumeY = (lots: number): number => (volume ? volume.bottom - (lots / maxLots) * (volume.bottom - volume.top) : 0);

  const weekly = candles && slot < MIN_DAY_SLOT;
  const groups = weekly ? weeksOf(shown) : shown.map((day, i) => ({ first: i, last: i, open: day.open, high: day.high, low: day.low, close: day.close }));
  const span = weekly ? slot * 5 : slot;
  const bodyWidth = Math.min(12, Math.max(1, span >= 5 ? span * 0.7 : span - 1));
  const hollow = bodyWidth >= HOLLOW_BODY;
  const paths: StockPlotLayout['paths'] = {
    wicksUp: '', wicksDown: '', bodiesUp: '', bodiesDown: '', volumeUp: '', volumeDown: '', busyUp: '', busyDown: '',
    close: candles ? '' : linePath(shown.map((day) => day.close), x, y),
    lines: drawn.map(({ line: name, values }) => ({ line: name, d: linePath(values, x, y) })),
  };
  const rose = (i: number, open: number, close: number): boolean => (close !== open ? close > open : (shown[i].changePct ?? 0) >= 0);
  if (candles) {
    for (const group of groups) {
      const centre = (x(group.first) + x(group.last)) / 2;
      const up = rose(group.first, group.open, group.close);
      const [top, bottom] = [y(Math.max(group.open, group.close)), y(Math.min(group.open, group.close))];
      const wicks = `M${n1(centre)} ${n1(y(group.high))}V${n1(top)}M${n1(centre)} ${n1(bottom)}V${n1(y(group.low))}`;
      const inset = up && hollow ? 0.6 : 0;
      const body = box(centre - bodyWidth / 2 + inset, top, bodyWidth - inset * 2, Math.max(1, bottom - top));
      if (up) { paths.wicksUp += wicks; paths.bodiesUp += body; } else { paths.wicksDown += wicks; paths.bodiesDown += body; }
    }
  }

  const busyShown = volume ? busyDays(shown) : [];
  const barWidth = Math.min(12, Math.max(0.8, slot >= 4 ? slot * 0.7 : slot - 0.7));
  if (volume) {
    shown.forEach((day, i) => {
      if (!day.lots) return;
      const top = Math.min(volumeY(day.lots), volume.bottom - 1);
      const bar = box(x(i) - barWidth / 2, top, barWidth, volume.bottom - top);
      const up = day.changePct === null ? day.close >= day.open : day.changePct >= 0;
      const which = busyShown.includes(day) ? (up ? 'busyUp' : 'busyDown') : (up ? 'volumeUp' : 'volumeDown');
      paths[which] += bar;
    });
  }

  const label = (marks: { x: number; y: number; text: string }[], taken: [number, number][] = []): StockMark[] => {
    const placed = [...taken];
    return marks.map((mark) => {
      const wide = textWidth(mark.text, fontSize);
      const centre = Math.min(right - wide / 2, Math.max(left + wide / 2, mark.x));
      const [from, to] = [centre - wide / 2 - 4, centre + wide / 2 + 4];
      if (placed.some(([a, b]) => from < b && to > a)) return { ...mark, labelX: null };
      placed.push([from, to]);
      return { ...mark, labelX: centre };
    });
  };
  const caption: [number, number] = [left, left + textWidth(args.volumeText, fontSize) + 8];
  const indexOf = (day: StockDay): number => shown.indexOf(day);

  const last = lastText ? { at: y(end.close), label: lastText } : null;
  return {
    width, height, fontSize, left, right, slot, price, volume, weekly, hollow, last, paths, x, y,
    priceTicks: tickPrices.map((value) => ({ at: y(value), label: priceText(value, tickDecimals) })),
    volumeTick: volume && volumeNice > 0 ? { at: volumeY(volumeNice), label: volumeText(chart, volumeNice) } : null,
    dateTicks: dateTicks(shown, x, left, right, fontSize),
    dividends: label(dividendsShown(chart, shown).map(({ day, cash }) => ({ x: x(indexOf(day)), y: price.bottom, text: args.dividendText(cash) }))),
    busy: label(busyShown.map((day) => ({ x: x(indexOf(day)), y: volumeY(day.lots ?? 0), text: args.busyText(day.times ?? 0) })), [caption]),
    indexAt: (at) => Math.max(0, Math.min(shown.length - 1, Math.floor((at - left) / slot))),
  };
}
