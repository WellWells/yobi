import { SANYING_LINE } from './ntmetroStations';
import { isOffDay } from './taiwanCalendar';

export const SANYING_TIMETABLE_PAGE = 'https://www.ntmetro.com.tw/basic/?mode=detail&node=863';
export const SANYING_RUNTIME_PAGE = 'https://www.ntmetro.com.tw/basic/?node=10165';

const STEP_MINUTES = [2, 3, 2, 3, 3, 3, 5, 2, 2, 4, 3] as const;

export type SanyingDayType = 'weekday' | 'holiday';

type FirstLastRow = readonly [string, 'LB01' | 'LB12', string, string, string, string?];

export const SANYING_FIRST_LAST: readonly FirstLastRow[] = [
  ['LB01', 'LB12', '06:00', '06:00', '00:00'],
  ['LB02', 'LB12', '06:02', '06:02', '00:02'],
  ['LB02', 'LB01', '06:03', '06:03', '00:31', '23:46'],
  ['LB03', 'LB12', '06:00', '06:00', '00:05'],
  ['LB03', 'LB01', '06:00', '06:00', '00:28', '23:43'],
  ['LB04', 'LB12', '06:03', '06:03', '00:08'],
  ['LB04', 'LB01', '06:03', '06:06', '00:25', '23:40'],
  ['LB05', 'LB12', '06:00', '06:05', '00:11'],
  ['LB05', 'LB01', '06:00', '06:03', '00:23', '23:37'],
  ['LB06', 'LB12', '06:03', '06:00', '00:14'],
  ['LB06', 'LB01', '06:03', '06:00', '00:20', '23:34'],
  ['LB07', 'LB12', '06:00', '06:03', '00:17'],
  ['LB07', 'LB01', '06:00', '06:00', '00:16', '23:31'],
  ['LB08', 'LB12', '06:05', '06:00', '00:22'],
  ['LB08', 'LB01', '06:00', '06:02', '00:11', '23:26'],
  ['LB09', 'LB12', '06:00', '06:02', '00:25'],
  ['LB09', 'LB01', '06:03', '06:00', '00:09', '23:24'],
  ['LB10', 'LB12', '06:02', '06:00', '00:27'],
  ['LB10', 'LB01', '06:00', '06:06', '00:06', '23:21'],
  ['LB11', 'LB12', '06:00', '06:04', '00:31'],
  ['LB11', 'LB01', '06:03', '06:03', '00:03', '23:18'],
  ['LB12', 'LB01', '06:00', '06:00', '00:00', '23:15'],
];

export const SANYING_HEADWAY = {
  peak: ['06:30–08:30', '17:30–19:30'],
  peakMinutes: 6,
  offPeakMinutes: 8,
  service: '06:00–24:00',
} as const;

export function sanyingDayType(date: string): SanyingDayType {
  return isOffDay(date) ? 'holiday' : 'weekday';
}

export function serviceDayClock(text: string): string {
  const [h, m] = text.split(':');
  const hour = Number(h);
  return hour < 4 ? `${hour + 24}:${m}` : text;
}

function lineIndex(code: string): number {
  const index = SANYING_LINE.indexOf(code);
  if (index < 0) throw new Error(`Unknown Sanying station ${code}`);
  return index;
}

export function sanyingMinutes(fromCode: string, toCode: string): number {
  const [a, b] = [lineIndex(fromCode), lineIndex(toCode)].sort((x, y) => x - y);
  return STEP_MINUTES.slice(a, b).reduce((sum, step) => sum + step, 0);
}

export interface SanyingFirstLast {
  toward: 'LB01' | 'LB12';
  first: string;
  last: string;
  lastToBannan?: string;
}

export function sanyingFirstLast(fromCode: string, toCode: string, dayType: SanyingDayType): SanyingFirstLast | undefined {
  const toward = lineIndex(toCode) > lineIndex(fromCode) ? 'LB12' : 'LB01';
  const row = SANYING_FIRST_LAST.find(([station, dir]) => station === fromCode && dir === toward);
  if (!row) return undefined;
  const [, , weekday, holiday, last, bannan] = row;
  return {
    toward,
    first: dayType === 'weekday' ? weekday : holiday,
    last: serviceDayClock(last),
    ...(bannan ? { lastToBannan: bannan } : {}),
  };
}
