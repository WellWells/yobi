import { CalendarArgumentError } from './eventTime';

export const EVENTS_LIMIT_DEFAULT = 50;
export const EVENTS_LIMIT_MAX = 100;

export interface EventArgs {
  title?: string;
  start?: string;
  end?: string;
  all_day?: boolean;
  location?: string;
  description?: string;
}

export function optionalString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string') throw new CalendarArgumentError(`${key} must be a string`);
  return value;
}

function optionalBoolean(args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key];
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new CalendarArgumentError(`${key} must be true or false`);
}

export function optionalCount(args: Record<string, unknown>, key: string): number | undefined {
  const raw = args[key];
  const value = typeof raw === 'string' ? (raw.trim() ? Number(raw) : undefined) : raw;
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function eventArgs(args: Record<string, unknown>): EventArgs {
  return {
    title: optionalString(args, 'title'),
    start: optionalString(args, 'start') || undefined,
    end: optionalString(args, 'end') || undefined,
    all_day: optionalBoolean(args, 'all_day'),
    location: optionalString(args, 'location'),
    description: optionalString(args, 'description'),
  };
}
