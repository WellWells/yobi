import type { Coordinate } from '../appleMaps';
import { googleDay, googleWeeklyHours, slotMinutes } from '../mapPlaceFacts';
import { FEATURE_ID } from '../mapPlaceId';
import { GOOGLE_ORIGIN } from './mapsSource';
import { at, listAt, numberAt, textAt } from './googleJson';

export interface MapsPlace {
  id: string;
  name: string;
  link: string;
  categories: string[];
  rating: number | null;
  reviews: number | null;
  address: string;
  coordinate: Coordinate | null;
  phone: string;
  website: string;
  description: string;
  permanentlyClosed: boolean;
  hours: string[];
  hoursToday: string;
  openNow: boolean | null;
}

const PERMANENTLY_CLOSED = 1;
const DAY_MINUTES = 1_440;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function placeLink(featureId: string): string {
  const match = FEATURE_ID.exec(featureId);
  return match ? `${GOOGLE_ORIGIN}/maps?cid=${BigInt(`0x${match[1]}`)}` : '';
}

function localClock(now: Date, timeZone: string): { weekday: number; minute: number } | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(now);
    const part = (type: string): string => parts.find((entry) => entry.type === type)?.value ?? '';
    const weekday = WEEKDAYS.indexOf(part('weekday')) + 1;
    return weekday > 0 ? { weekday, minute: Number(part('hour')) * 60 + Number(part('minute')) } : null;
  } catch {
    return null;
  }
}

function isOpen(days: readonly unknown[], clock: { weekday: number; minute: number }): boolean {
  const covers = (weekday: number, minute: number): boolean => {
    const day = days.find((entry) => at(entry, 1) === weekday);
    return listAt(day, 3).some((slot) => {
      const span = slotMinutes(slot);
      return span !== null && minute >= span.from && minute < span.to;
    });
  };
  const yesterday = clock.weekday === 1 ? 7 : clock.weekday - 1;
  return covers(clock.weekday, clock.minute) || covers(yesterday, clock.minute + DAY_MINUTES);
}

function readableDays(days: readonly unknown[]): unknown[] {
  return days.map((day) => {
    const slots = listAt(day, 3);
    if (slots.length === 0 || slots.some((slot) => slotMinutes(slot))) return day;
    return Object.assign([...(day as unknown[])], { 3: [['closed']] });
  });
}

export function parsePlace(node: unknown, now: Date): MapsPlace | null {
  const id = textAt(node, 10);
  const name = textAt(node, 11);
  if (!name || !FEATURE_ID.test(id)) return null;
  const lat = numberAt(node, 9, 2);
  const lng = numberAt(node, 9, 3);
  const days = listAt(node, 203, 0);
  const clock = localClock(now, textAt(node, 30));
  const today = clock ? days.filter((day) => at(day, 1) === clock.weekday) : [];
  const website = textAt(node, 7, 0);
  return {
    id,
    name,
    link: placeLink(id),
    categories: listAt(node, 13).filter((entry): entry is string => typeof entry === 'string'),
    rating: numberAt(node, 4, 7),
    reviews: numberAt(node, 4, 8),
    address: textAt(node, 39) || textAt(node, 18),
    coordinate: lat === null || lng === null ? null : { lat, lng },
    phone: textAt(node, 178, 0, 0),
    website: /^https?:\/\//i.test(website) ? website : '',
    description: textAt(node, 32, 1, 1),
    permanentlyClosed: at(node, 23) === PERMANENTLY_CLOSED,
    hours: googleWeeklyHours(readableDays(days)),
    hoursToday: (googleWeeklyHours(readableDays(today))[0] ?? '').replace(/^\w+: /, ''),
    openNow: clock && days.length > 0 ? isOpen(days, clock) : null,
  };
}

export interface TodaysHours {
  slots: { from: number; to: number }[];
}

export function todaysHours(root: unknown, now: Date): TodaysHours | null {
  const node = at(root, 6);
  const clock = localClock(now, textAt(node, 30));
  const day = clock ? listAt(node, 203, 0).find((entry) => at(entry, 1) === clock.weekday) : undefined;
  return day ? { slots: listAt(day, 3).flatMap((slot) => slotMinutes(slot) ?? []) } : null;
}

export function weekAhead(root: unknown): { zone: string; days: NonNullable<ReturnType<typeof googleDay>>[] } {
  const node = at(root, 6);
  return { zone: textAt(node, 30), days: listAt(node, 203, 0).flatMap((day) => googleDay(day) ?? []) };
}

export interface PlaceDetails extends MapsPlace {
  stars: number[];
  topics: { topic: string; mentions: number }[];
  amenities: { group: string; has: string[]; hasNot: string[] }[];
  extentMeters: number;
}

function parseAmenities(node: unknown): PlaceDetails['amenities'] {
  return listAt(node, 100, 1).flatMap((group) => {
    const named = (value: number): string[] => listAt(group, 2)
      .filter((entry) => at(entry, 2, 1, 0, 0) === value)
      .map((entry) => textAt(entry, 1))
      .filter(Boolean);
    const has = named(1);
    const hasNot = named(0);
    return has.length + hasNot.length > 0 ? [{ group: textAt(group, 1), has, hasNot }] : [];
  });
}

export function parsePlaceDetails(root: unknown, now: Date): PlaceDetails | null {
  const node = at(root, 6);
  const place = parsePlace(node, now);
  if (!place) return null;
  const stars = listAt(node, 175, 3).filter((count): count is number => typeof count === 'number');
  return {
    ...place,
    address: textAt(node, 149) || place.address,
    stars: stars.length === 5 ? stars : [],
    topics: listAt(node, 153, 0).flatMap((entry) => {
      const topic = textAt(entry, 1);
      const mentions = numberAt(entry, 3, 4);
      return topic && mentions ? [{ topic, mentions }] : [];
    }),
    amenities: parseAmenities(node),
    extentMeters: numberAt(root, 4, 0, 0) ?? 0,
  };
}
