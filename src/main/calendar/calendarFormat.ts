export interface CalendarEvent {
  title: string;
  link: string;
  location: string;
  start: Date;
  end: Date;
  allDay: boolean;
  uid?: string;
  description?: string;
  recurring?: boolean;
  invited?: boolean;
}

export interface CalendarWindow {
  start: Date;
  end: Date;
}

export const DEFAULT_CALENDAR_DAYS = 7;
export const MAX_CALENDAR_DAYS = 31;

const BYTE_ORDER_MARK = String.fromCharCode(0xfe_ff);

export class IcsParseError extends Error {
  constructor(detail: string) {
    super(`Not an iCalendar file: ${detail}`);
    this.name = 'IcsParseError';
  }
}

export function stripByteOrderMark(text: string): string {
  return text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text;
}

export function isIcsText(text: string): boolean {
  return /^\s*BEGIN:VCALENDAR/i.test(stripByteOrderMark(text));
}

export function localMidnight(day: Date, offset: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset);
}

export function calendarWindow(range: string, days: number, now: Date): CalendarWindow {
  if (range === 'tomorrow') return { start: localMidnight(now, 1), end: localMidnight(now, 2) };
  if (range === 'days') {
    const span = Math.min(MAX_CALENDAR_DAYS, Math.max(1, Math.floor(days) || DEFAULT_CALENDAR_DAYS));
    return { start: localMidnight(now, 0), end: localMidnight(now, span) };
  }
  return { start: localMidnight(now, 0), end: localMidnight(now, 1) };
}

export function soonWindow(minutes: number, now: Date): { window: CalendarWindow; last: Date; starts: (event: CalendarEvent) => boolean } {
  const last = new Date(now.getTime() + minutes * 60_000);
  return {
    window: { start: now, end: new Date(last.getTime() + 1_000) },
    last,
    starts: (event) => !event.allDay && event.start > now && event.start <= last,
  };
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function localDateLabel(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function localTimeLabel(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function sameLocalDay(a: Date, b: Date): boolean {
  return localDateLabel(a) === localDateLabel(b);
}

function lastDayOf(event: CalendarEvent): Date {
  const last = localMidnight(event.end, -1);
  return last < event.start ? event.start : last;
}

export interface CalendarEventRecord {
  title: string;
  link: string;
  start: string;
  end: string;
  time: string;
  allDay: string;
  location: string;
}

export function toEventRecord(event: CalendarEvent, untitled: string): CalendarEventRecord {
  const stamp = (date: Date): string => `${localDateLabel(date)} ${localTimeLabel(date)}`;
  return {
    title: event.title || untitled,
    link: event.link,
    start: event.allDay ? localDateLabel(event.start) : stamp(event.start),
    end: event.allDay ? localDateLabel(lastDayOf(event)) : stamp(event.end),
    time: event.allDay ? '' : localTimeLabel(event.start),
    allDay: event.allDay ? '1' : '0',
    location: event.location,
  };
}

export interface EventLineLabels {
  allDay: string;
  untitled: string;
}

export function formatEventLine(event: CalendarEvent, window: CalendarWindow, labels: EventLineLabels): string {
  const oneDay = localMidnight(window.start, 1).getTime() >= window.end.getTime();
  const anchor = oneDay ? window.start : event.start;
  const at = (date: Date): string => (sameLocalDay(date, anchor) ? localTimeLabel(date) : `${localDateLabel(date)} ${localTimeLabel(date)}`);
  const last = lastDayOf(event);
  const spansDays = event.allDay && !sameLocalDay(event.start, last);
  let when: string;
  if (event.allDay) {
    when = spansDays ? `${labels.allDay} ${localDateLabel(event.start)}–${localDateLabel(last)}` : labels.allDay;
  } else {
    when = event.end.getTime() > event.start.getTime() ? `${at(event.start)}–${at(event.end)}` : at(event.start);
  }
  const prefix = oneDay || spansDays ? '' : `${localDateLabel(event.start)} `;
  const place = event.location ? ` @ ${event.location}` : '';
  return `${prefix}${when} ${event.title || labels.untitled}${place}`;
}
