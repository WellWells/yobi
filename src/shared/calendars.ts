export type CalendarKind = 'ics' | 'caldav';

export interface CalendarSummary {
  id: string;
  name: string;
  host: string;
  unreadable: boolean;
  kind: CalendarKind;
  account: string;
  writable: boolean;
}

export interface CalendarSaveRequest {
  id?: string;
  name: string;
  url: string;
}

export type CalendarSaveError = 'name' | 'duplicate' | 'url' | 'missing';

export type CalendarSaveResult =
  | { ok: true; id: string; calendars: CalendarSummary[] }
  | { ok: false; error: CalendarSaveError };

export interface CalendarTestRequest {
  id?: string;
  url: string;
}

export type CalendarTestResult =
  | { ok: true; count: number; days: number }
  | { ok: false; error: string };

export const CALENDAR_NAME_MAX = 60;

export const CALENDAR_STEP_RANGES = ['today', 'tomorrow', 'days', 'soon'] as const;
export type CalendarStepRange = typeof CALENDAR_STEP_RANGES[number];

export const DEFAULT_CALENDAR_MINUTES = 20;
export const MAX_CALENDAR_MINUTES = 1_440;

export const DEFAULT_CALENDAR_MAX_EVENTS = 20;
export const MAX_CALENDAR_MAX_EVENTS = 100;

export function normalizeCalendarUrl(raw: string): string {
  const trimmed = raw.trim().replace(/^webcals?:\/\//i, 'https://');
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : '';
  } catch {
    return '';
  }
}

export function calendarHost(url: string): string {
  return URL.canParse(url) ? new URL(url).hostname : '';
}

export const GOOGLE_CALENDAR_HOST = 'calendar.google.com';

export function calendarNameKey(name: string): string {
  return name.normalize('NFKC').trim().toLowerCase();
}
