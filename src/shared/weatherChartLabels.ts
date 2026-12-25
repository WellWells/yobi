import { fillTemplate } from './fillTemplate';
import { dayText } from './stockChart';
import { daySpans, skyIn, weatherDays, type DayPart, type TurnWeatherChart } from './weatherChart';
import { SKIES, type Sky } from './weatherCodes';

export interface WeatherChartLabels {
  temperature: string;
  chance: string;
  chanceHighest: string;
  rain: string;
  rainTotal: string;
  source: string;
  sourceCwa: string;
  sourceMixed: string;
  parts: Record<DayPart, string>;
  weekdays: string[];
  sky: Record<Sky, string>;
  summary: string;
}

export function buildWeatherChartLabels(t: (key: string) => string): WeatherChartLabels {
  return {
    temperature: t('weatherChart.temperature'),
    chance: t('weatherChart.chance'), chanceHighest: t('weatherChart.chanceHighest'), rain: t('weatherChart.rain'), rainTotal: t('weatherChart.rainTotal'),
    source: t('weatherChart.source'), sourceCwa: t('weatherChart.sourceCwa'), sourceMixed: t('weatherChart.sourceMixed'), summary: t('weatherChart.summary'),
    parts: { morning: t('weatherChart.part.morning'), noon: t('weatherChart.part.noon'), afternoon: t('weatherChart.part.afternoon'), evening: t('weatherChart.part.evening') },
    weekdays: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((day) => t(`weatherChart.weekday.${day}`)),
    sky: Object.fromEntries(SKIES.map((sky) => [sky, t(`weatherChart.sky.${sky}`)])) as Record<Sky, string>,
  };
}

export const degrees = (value: number | null): string => (value === null ? '–' : `${Number(value.toFixed(0))}°`.replace('-', '−'));
export const chanceText = (value: number | null): string => (value === null ? '–' : `${Math.round(value)}%`);
export const rainText = (value: number | null, chart: TurnWeatherChart): string => (value === null ? '–' : String(Number(value.toFixed(chart.p === 'inch' ? 2 : 1))));
export const rainCaption = (chart: TurnWeatherChart, labels: WeatherChartLabels): string => fillTemplate(labels.rain, { unit: chart.p });
export const rainAmount = (value: number | null, chart: TurnWeatherChart, labels: WeatherChartLabels): string => fillTemplate(labels.rainTotal, { amount: rainText(value, chart), unit: chart.p });
export const monthDay = (ymd: string): string => ymd.slice(5).replace('-', '/');
export const hourText = (hour: number): string => `${String(hour).padStart(2, '0')}:00`;

export function weatherTotals(chart: TurnWeatherChart): { low: number | null; high: number | null; chance: number | null; rain: number | null } {
  const days = weatherDays(chart);
  const pick = (values: (number | null)[], of: (...all: number[]) => number): number | null => {
    const present = values.filter((value) => value !== null);
    return present.length > 0 ? of(...present) : null;
  };
  return {
    low: pick(days.map((day) => day.low), Math.min), high: pick(days.map((day) => day.high), Math.max),
    chance: pick(days.map((day) => day.chance), Math.max), rain: pick(days.map((day) => day.rain), (...all) => all.reduce((sum, one) => sum + one, 0)),
  };
}

export function weatherSpan(chart: TurnWeatherChart): string {
  const days = weatherDays(chart);
  const [first, last] = [days[0].date, days[days.length - 1].date].map((day) => day.replaceAll('-', '/'));
  return first === last ? first : `${first} – ${last}`;
}

export function weatherNotes(chart: TurnWeatherChart, labels: WeatherChartLabels): string[] {
  const { chance, rain } = weatherTotals(chart);
  return [
    ...(chance === null ? [] : [`${labels.chanceHighest} ${chanceText(chance)}`]),
    ...(rain === null ? [] : [rainAmount(rain, chart, labels)]),
  ];
}

export function sourceText(chart: TurnWeatherChart, labels: WeatherChartLabels): string {
  if (chart.s !== 'cwa') return labels.source;
  if (!chart.o?.length) return labels.sourceCwa;
  const days = daySpans([...chart.o].sort((a, b) => a - b).map(dayText)).map(([from, to]) => (from === to ? monthDay(from) : `${monthDay(from)}–${monthDay(to)}`));
  return fillTemplate(labels.sourceMixed, { days: days.join(', ') });
}

export function skyOfDay(chart: TurnWeatherChart): Sky | null {
  return weatherDays(chart).length === 1 ? skyIn(chart.h) : null;
}

export const placeOf = (chart: TurnWeatherChart): string => chart.n.replace(/, 臺灣$/, '');

export const dayWithWeekday = (chart: TurnWeatherChart, labels: WeatherChartLabels): string => `${weatherSpan(chart)} ${labels.weekdays[new Date(weatherDays(chart)[0].date).getUTCDay()]}`;

export function weatherSummary(chart: TurnWeatherChart, labels: WeatherChartLabels): string {
  const { low, high } = weatherTotals(chart);
  const sky = skyOfDay(chart);
  return fillTemplate(labels.summary, { name: placeOf(chart), when: weatherSpan(chart), low: degrees(low), high: degrees(high), rain: [...(sky ? [labels.sky[sky]] : []), ...weatherNotes(chart, labels)].join(', ') });
}
