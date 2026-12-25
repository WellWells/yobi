import { showsChance, weatherDays, type TurnWeatherChart } from '../../../../shared/weatherChart';
import { chanceText, degrees, monthDay } from '../../../../shared/weatherChartLabels';
import { box, DIGIT, linePath, niceTicks, textWidth, type StockTick } from './stockPlotLayout';

interface WeatherPoint { temp: number | null; rain: number | null }
export interface PlotNote { x: number; y: number; text: string }

export interface WeatherPlotLayout {
  width: number;
  height: number;
  fontSize: number;
  left: number;
  right: number;
  warm: { top: number; bottom: number };
  rain: { top: number; bottom: number };
  warmTicks: StockTick[];
  rainTicks: StockTick[];
  dateTicks: StockTick[];
  dayLines: number[];
  line: string;
  bars: string;
  notes: PlotNote[];
  count: number;
  x: (index: number) => number;
  y: (degree: number) => number;
  indexAt: (x: number) => number;
}

export function weatherPlotLayout({ chart, width, height, fontSize }: {
  chart: TurnWeatherChart; width: number; height: number; fontSize: number;
}): WeatherPlotLayout {
  const chance = showsChance(chart);
  const days = weatherDays(chart);
  const points = chart.h.map((row): WeatherPoint => ({ temp: row[2], rain: chance ? row[3] : row[4] }));

  const temps = points.map((point) => point.temp).filter((value) => value !== null);
  let [low, high] = [Math.min(...temps), Math.max(...temps)];
  const { values, step } = niceTicks(Math.floor(low - 1), Math.ceil(high + 1), 4);
  [low, high] = [Math.floor(low - 1), Math.ceil(high + 1)];
  const mostRain = chance ? 100 : Math.max(chart.p === 'inch' ? 0.1 : 2, ...points.map((point) => point.rain ?? 0));
  const rainMarks = chance ? [50, 100] : niceTicks(0, mostRain, 2).values.filter((value) => value > 0);
  const warmTicks = values.filter((value) => Number.isInteger(value) || step < 1);
  const rainLabel = (value: number): string => (chance ? chanceText(value) : String(value));

  const widest = Math.max(...warmTicks.map((value) => degrees(value).length), ...rainMarks.map((value) => rainLabel(value).length));
  const left = 1;
  const right = width - Math.ceil(widest * fontSize * DIGIT) - 10;
  const slot = (right - left) / points.length;
  const row = fontSize * 1.5;
  const axisTop = height - row;
  const warm = { top: row * 2 + 2, bottom: Math.round(axisTop * 0.66) - row };
  const rain = { top: Math.round(axisTop * 0.66) + row, bottom: axisTop - 4 };
  const x = (i: number): number => left + slot * (i + 0.5);
  const y = (degree: number): number => warm.bottom - ((degree - low) / (high - low)) * (warm.bottom - warm.top);
  const rainY = (value: number): number => rain.bottom - (Math.min(value, mostRain) / mostRain) * (rain.bottom - rain.top);

  const barWidth = Math.min(12, Math.max(0.8, slot >= 4 ? slot * 0.6 : slot - 0.5));
  let bars = '';
  points.forEach((point, i) => {
    if (point.rain) bars += box(x(i) - barWidth / 2, Math.min(rainY(point.rain), rain.bottom - 1), barWidth, rain.bottom - Math.min(rainY(point.rain), rain.bottom - 1));
  });

  const notes: PlotNote[] = [];
  const inside = (at: number, text: string): number => Math.min(right - textWidth(text, fontSize) / 2, Math.max(left + textWidth(text, fontSize) / 2, at));
  const note = (i: number, value: number, above: boolean): void => {
    const text = degrees(value);
    notes.push({ x: inside(x(i), text), y: above ? y(value) - 6 : y(value) + fontSize + 3, text });
  };
  const at = (value: number): number => points.findIndex((point) => point.temp === value);
  note(at(Math.max(...temps)), Math.max(...temps), true);
  if (Math.min(...temps) < Math.max(...temps)) note(at(Math.min(...temps)), Math.min(...temps), false);

  const starts = chart.h.flatMap((hour, i) => (i > 0 && hour[0] !== chart.h[i - 1][0] ? [i] : []));
  const dateTicks: StockTick[] = [];
  const addTick = (i: number, label: string): void => {
    const half = textWidth(label, fontSize) / 2;
    const before = dateTicks.at(-1);
    if (x(i) - half >= left - 1 && x(i) + half <= right + fontSize && (!before || x(i) - half >= before.at + textWidth(before.label, fontSize) / 2 + fontSize * 0.8)) dateTicks.push({ at: x(i), label });
  };
  if (days.length > 2) days.forEach((day) => addTick(Math.round(mean(chart.h.flatMap((hour, i) => (hour[0] === Number(day.date.replaceAll('-', '')) ? [i] : [])))), monthDay(day.date)));
  else chart.h.forEach((hour, i) => { if (chart.h.length <= 12 || hour[1] % 3 === 0) addTick(i, starts.includes(i) ? monthDay(days[1].date) : String(hour[1]).padStart(2, '0')); });

  return {
    width, height, fontSize, left, right, warm, rain, x, y, bars, notes, dateTicks,
    count: points.length,
    warmTicks: warmTicks.map((value) => ({ at: y(value), label: degrees(value) })),
    rainTicks: rainMarks.map((value) => ({ at: rainY(value), label: rainLabel(value) })),
    dayLines: starts.map((i) => left + slot * i),
    line: linePath(points.map((point) => point.temp), x, y),
    indexAt: (at) => Math.max(0, Math.min(points.length - 1, Math.floor((at - left) / slot))),
  };
}

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
