import { addDays } from '../rail/railTime';
import { CALENDAR_DATA, CALENDAR_DATA_YEARS } from './taiwanCalendarData';

export const CALENDAR_EXCEPTIONS: Readonly<Record<string, 'off' | 'work'>> = Object.fromEntries(CALENDAR_DATA);

export const CALENDAR_YEARS: readonly number[] = CALENDAR_DATA_YEARS;

function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function isWeekend(date: string): boolean {
  const day = weekday(date);
  return day === 0 || day === 6;
}

export function calendarKnown(date: string): boolean {
  return CALENDAR_YEARS.includes(Number(date.slice(0, 4)));
}

export function isOffDay(date: string): boolean {
  const exception = CALENDAR_EXCEPTIONS[date];
  if (exception) return exception === 'off';
  return isWeekend(date);
}

export function isWeekdayHoliday(date: string): boolean {
  return CALENDAR_EXCEPTIONS[date] === 'off' && !isWeekend(date);
}

export function isDayBeforeOffDay(date: string): boolean {
  return !isOffDay(date) && isOffDay(addDays(date, 1));
}

export function parseOfficeCalendarCsv(csv: string): [string, 'off' | 'work'][] {
  const lines = csv.replace(/^﻿/u, '').split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
  const header = lines[0]?.split(',').map((cell) => cell.trim()) ?? [];
  const dateAt = header.indexOf('西元日期');
  const offAt = header.indexOf('是否放假');
  if (dateAt < 0 || offAt < 0) throw new Error('office calendar CSV has no 西元日期/是否放假 columns');
  const out: [string, 'off' | 'work'][] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(',').map((cell) => cell.trim());
    const raw = /^(\d{4})(\d{2})(\d{2})$/u.exec(cells[dateAt] ?? '');
    const flag = cells[offAt];
    if (!raw || (flag !== '0' && flag !== '2')) throw new Error(`office calendar CSV row not understood: ${line}`);
    const date = `${raw[1]}-${raw[2]}-${raw[3]}`;
    const off = flag === '2';
    if (off !== isWeekend(date)) out.push([date, off ? 'off' : 'work']);
  }
  if (lines.length < 366) throw new Error(`office calendar CSV has ${lines.length - 1} days, not a year`);
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}
