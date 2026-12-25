import { at } from './maps/googleJson';

export interface PlaceFacts {
  address: string;
  phone: string;
  website: string;
  hours: string[];
}

const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

export function listingLines(listing: Partial<PlaceFacts> & { name?: string; category?: string }): string[] {
  const fields: [string, string | undefined][] = [
    ['Name', listing.name],
    ['Category', listing.category],
    ['Address', listing.address],
    ['Phone', listing.phone],
    ['Website', listing.website],
  ];
  const lines = fields.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`);
  const hours = listing.hours ?? [];
  return hours.length > 0 ? [...lines, 'Opening hours:', ...hours.map((line) => `  ${line}`)] : lines;
}

function text(value: unknown, max = 400): string {
  return typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
}

const DAY_MINUTES = 1_440;

function minutesOf(time: unknown): number | null {
  if (!Array.isArray(time)) return null;
  const [hour, minute] = [time[0] ?? 0, time[1] ?? 0];
  return typeof hour === 'number' && typeof minute === 'number' ? hour * 60 + minute : null;
}

function clock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export function slotMinutes(slot: unknown): { from: number; to: number } | null {
  const from = minutesOf(at(slot, 1, 0));
  const to = minutesOf(at(slot, 1, 1));
  if (from === null || to === null) return null;
  return { from, to: to <= from ? to + DAY_MINUTES : to };
}

function slotText(slot: unknown): string {
  const span = slotMinutes(slot);
  if (!span) return text(at(slot, 0), 60);
  if (span.from === 0 && span.to === DAY_MINUTES) return 'open 24 hours';
  return `${clock(span.from)}–${clock(span.to > DAY_MINUTES ? span.to - DAY_MINUTES : span.to)}`;
}

function dateText(date: unknown): string {
  const parts = [at(date, 0), at(date, 1), at(date, 2)];
  return parts.every((part) => typeof part === 'number') ? parts.map((part) => String(part).padStart(2, '0')).join('-') : '';
}

export function googleDay(day: unknown): { weekday: number; date: string; slots: { from: number; to: number }[]; special: boolean; holiday: string } | null {
  const weekday = at(day, 1);
  const slots = at(day, 3);
  if (typeof weekday !== 'number' || weekday < 1 || weekday > 7 || !Array.isArray(slots)) return null;
  return { weekday, date: dateText(at(day, 2)), slots: slots.flatMap((slot) => slotMinutes(slot) ?? []), special: at(day, 4) === 1, holiday: text(at(day, 6, 1), 80) };
}

function exceptionNote(day: unknown, weekday: string): string {
  const date = dateText(at(day, 2));
  if (!date) return '';
  const holiday = text(at(day, 6, 1), 80);
  if (at(day, 4) === 1) return ` (set for ${date} only, ${holiday ? `${holiday}, ` : ''}not the usual ${weekday} hours)`;
  return holiday ? ` (${date} is ${holiday}, hours may differ)` : '';
}

export function googleWeeklyHours(days: unknown): string[] {
  if (!Array.isArray(days)) return [];
  const byWeekday = new Map<number, string>();
  for (const day of days) {
    const weekday = at(day, 1);
    const slots = at(day, 3);
    if (typeof weekday !== 'number' || weekday < 1 || weekday > 7 || !Array.isArray(slots)) continue;
    const spans = slots.map(slotText).filter(Boolean);
    if (spans.length === 0 || byWeekday.has(weekday)) continue;
    byWeekday.set(weekday, `${spans.join(', ')}${exceptionNote(day, WEEKDAY_NAMES[weekday - 1])}`);
  }
  if (byWeekday.size === 0) return [];
  return WEEKDAY_NAMES.flatMap((name, i) => {
    const spans = byWeekday.get(i + 1);
    return spans ? [`${name}: ${spans}`] : [];
  });
}

function website(entry: unknown): string {
  const url = text(at(entry, 0), 2_000);
  return /^https?:\/\//i.test(url) ? url : '';
}

function placeIn(raw: string | null | undefined): unknown {
  if (!raw) return undefined;
  try {
    return at(JSON.parse(raw.replace(/^\)\]\}'\s*/, '')), 6);
  } catch {
    return undefined;
  }
}

export function placeNameFromPreview(raw: string | null | undefined): string {
  return text(at(placeIn(raw), 11));
}

export function placeFactsFromPreview(raw: string | null | undefined): PlaceFacts | null {
  const place = placeIn(raw);
  if (!Array.isArray(place)) return null;
  const facts: PlaceFacts = {
    address: text(at(place, 149)) || text(at(place, 39)),
    phone: text(at(place, 178, 0, 0), 60),
    website: website(at(place, 7)),
    hours: googleWeeklyHours(at(place, 203, 0)),
  };
  return facts.address || facts.phone || facts.website || facts.hours.length > 0 ? facts : null;
}
