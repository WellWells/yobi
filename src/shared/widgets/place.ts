import { addDays } from '../dateSpan';
import { isReadTime } from './readTime';

export const PLACE_SORTS = ['relevant', 'newest', 'highest', 'lowest'] as const;
export type PlaceSort = (typeof PLACE_SORTS)[number];
export const PLACE_REVIEW_COUNTS = [20, 60] as const;

export interface PlaceQuery {
  k: 'place';
  id: string;
  s: PlaceSort;
  c: (typeof PLACE_REVIEW_COUNTS)[number];
}

export type PlaceSlot = [from: number, to: number];

export interface PlaceDay {
  w: number;
  d?: string;
  s: PlaceSlot[];
  x?: 1;
  o?: string;
}

export interface PlaceReview { a: string; s: number; d: string; x: string; y?: string }

export interface PlaceWidget {
  k: 'place';
  v: 1;
  r: number;
  map: 'google' | 'apple';
  name: string;
  link: string;
  words: string;
  at?: [lat: number, lng: number];
  extent?: number;
  kinds: string[];
  address?: string;
  phone?: string;
  website?: string;
  about?: string;
  rating?: number;
  count?: number;
  stars?: number[];
  topics: [topic: string, mentions: number][];
  offers: [group: string, has: string[]][];
  zone?: string;
  days: PlaceDay[];
  gone?: 1;
  photos: string[];
  q?: PlaceQuery;
  reviews: PlaceReview[];
}

export interface PlaceView {
  n: number;
  c?: [lat: number, lng: number, zoom: number];
  week?: 1;
  more?: 1;
}

export const PLACE_REVIEWS_FIRST = 3;
export const PLACE_REVIEWS_STEP = 5;
export const PLACE_PHOTOS_MAX = 10;
export const PLACE_PHOTOS_PRINTED = 5;
export const PLACE_TOPICS_MAX = 8;
export const PLACE_REVIEW_MAX_CHARS = 2_000;
const REVIEWS_MAX = 60;
const DAY_MINUTES = 1_440;
const DAY_MS = 86_400_000;
export const MAP_CREDITS = [['OpenFreeMap', 'https://openfreemap.org'], ['OpenMapTiles', 'https://www.openmaptiles.org'], ['OpenStreetMap', 'https://www.openstreetmap.org/copyright']] as const;
export const MAP_ZOOM = { min: 2, max: 19 } as const;

const FEATURE_ID = /^0x[0-9a-f]{1,16}:0x[0-9a-f]{1,16}$/i;
const PHOTO_FILE = /[\\/]gmap-[0-9a-f]{24}\.(?:jpg|png|webp)$/;

type Raw = Record<string, unknown>;
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const named = (v: unknown, max: number): v is string => text(v, max) && v.trim() !== '';
const between = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;
const whole = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && between(v, min, max);
const webLink = (v: unknown): v is string => text(v, 3_000) && /^https?:\/\/[^\s]+$/i.test(v);
const date = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const listOf = <T>(v: unknown, max: number, is: (one: unknown) => one is T): v is T[] => Array.isArray(v) && v.length <= max && v.every(is);

function isZone(v: unknown): v is string {
  if (!named(v, 60)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: v });
    return true;
  } catch {
    return false;
  }
}

export function readPlaceQuery(raw: unknown): PlaceQuery | null {
  const { k, id, s, c } = (raw ?? {}) as Raw;
  const sort = PLACE_SORTS.find((one) => one === s);
  const count = PLACE_REVIEW_COUNTS.find((one) => one === c);
  return k === 'place' && typeof id === 'string' && FEATURE_ID.test(id) && sort && count ? { k, id, s: sort, c: count } : null;
}

const isSlot = (v: unknown): v is PlaceSlot => Array.isArray(v) && v.length === 2 && whole(v[0], 0, DAY_MINUTES) && whole(v[1], 0, 2 * DAY_MINUTES) && v[1] > v[0];

function isDay(raw: unknown): raw is PlaceDay {
  const { w, d, s, x, o } = (raw ?? {}) as Raw;
  return whole(w, 1, 7) && (d === undefined || date(d)) && listOf(s, 6, isSlot) && (x === undefined || x === 1) && (o === undefined || named(o, 120));
}

function isReview(raw: unknown): raw is PlaceReview {
  const { a, s, d, x, y } = (raw ?? {}) as Raw;
  return text(a, 200) && whole(s, 0, 5) && (d === '' || date(d)) && named(x, PLACE_REVIEW_MAX_CHARS + 1) && (y === undefined || named(y, PLACE_REVIEW_MAX_CHARS + 1));
}

const isTopic = (v: unknown): v is [string, number] => Array.isArray(v) && v.length === 2 && named(v[0], 120) && whole(v[1], 1, 1e9);
const isOffer = (v: unknown): v is [string, string[]] => Array.isArray(v) && v.length === 2 && text(v[0], 120) && listOf(v[1], 60, (one): one is string => named(one, 120));
const isPhoto = (v: unknown): v is string => text(v, 1_000) && PHOTO_FILE.test(v);

export function readPlace(raw: unknown): PlaceWidget | null {
  const { k, v, r, map, name, link, words, at, extent, kinds, address, phone, website, about, rating, count, stars, topics, offers, zone, days, gone, photos, q, reviews } = (raw ?? {}) as Raw;
  if (k !== 'place' || v !== 1 || !isReadTime(r) || (map !== 'google' && map !== 'apple')) return null;
  if (!named(name, 400) || !webLink(link) || !text(words, 8_000)) return null;
  if (at !== undefined && !(Array.isArray(at) && at.length === 2 && between(at[0], -90, 90) && between(at[1], -180, 180))) return null;
  if (extent !== undefined && !between(extent, 0, 1e8)) return null;
  if (!listOf(kinds, 20, (one): one is string => named(one, 120))) return null;
  if (![[address, 1_000], [phone, 120], [about, 4_000]].every(([one, max]) => one === undefined || named(one, max as number))) return null;
  if (website !== undefined && !webLink(website)) return null;
  if ((rating !== undefined && !between(rating, 0, 5)) || (count !== undefined && !whole(count, 0, 1e9))) return null;
  if (stars !== undefined && !(listOf(stars, 5, (one): one is number => whole(one, 0, 1e9)) && stars.length === 5)) return null;
  if (!listOf(topics, PLACE_TOPICS_MAX, isTopic) || !listOf(offers, 30, isOffer)) return null;
  if ((zone !== undefined && !isZone(zone)) || !listOf(days, 7, isDay) || (gone !== undefined && gone !== 1)) return null;
  if (!listOf(photos, PLACE_PHOTOS_MAX, isPhoto) || !listOf(reviews, REVIEWS_MAX, isReview)) return null;
  const query = q === undefined ? undefined : readPlaceQuery(q);
  if (query === null) return null;
  return {
    k, v, r, map, name, link, words, kinds: [...kinds],
    ...(at !== undefined ? { at: [at[0], at[1]] as [number, number] } : {}),
    ...(extent !== undefined ? { extent } : {}),
    ...(address !== undefined ? { address: address as string } : {}),
    ...(phone !== undefined ? { phone: phone as string } : {}),
    ...(website !== undefined ? { website } : {}),
    ...(about !== undefined ? { about: about as string } : {}),
    ...(rating !== undefined ? { rating } : {}),
    ...(count !== undefined ? { count } : {}),
    ...(stars !== undefined ? { stars: [...stars] } : {}),
    topics: topics.map(([topic, mentions]) => [topic, mentions]),
    offers: offers.map(([group, has]) => [group, [...has]]),
    ...(zone !== undefined ? { zone } : {}),
    days: days.map(({ w, d, s, x, o }) => ({ w, ...(d ? { d } : {}), s: s.map(([from, to]) => [from, to] as PlaceSlot), ...(x ? { x } : {}), ...(o ? { o } : {}) })),
    ...(gone ? { gone } : {}),
    photos: [...photos],
    ...(query ? { q: query } : {}),
    reviews: reviews.map(({ a, s, d, x, y }) => ({ a, s, d, x, ...(y ? { y } : {}) })),
  };
}

export const defaultPlaceView = (): PlaceView => ({ n: PLACE_REVIEWS_FIRST });

export function readPlaceView(raw: unknown, widget: PlaceWidget): PlaceView {
  const { n, c, week, more } = (raw ?? {}) as Raw;
  const camera = Array.isArray(c) && c.length === 3 && between(c[0], -90, 90) && between(c[1], -180, 180) && between(c[2], 0, 24);
  return {
    n: whole(n, 0, REVIEWS_MAX) ? Math.max(Math.min(n, widget.reviews.length), Math.min(PLACE_REVIEWS_FIRST, widget.reviews.length)) : PLACE_REVIEWS_FIRST,
    ...(camera && widget.at ? { c: [c[0], c[1], c[2]] as [number, number, number] } : {}),
    ...(week === 1 ? { week } : {}),
    ...(more === 1 ? { more } : {}),
  };
}

const squeezed = (words: string): string => words.replace(/\s+/g, ' ').trim();

export function standsForAnswer(widgets: readonly { k: string }[], answer: string): boolean {
  return widgets.some((one) => one.k === 'place' && squeezed((one as PlaceWidget).words) === squeezed(answer));
}

export function placeZoom({ at, extent = 0 }: Pick<PlaceWidget, 'at' | 'extent'>): number {
  if (!at || extent <= 6_000) return 16;
  const zoom = Math.log2((40_075_016 * Math.cos((at[0] * Math.PI) / 180)) / (extent * 0.6));
  return Math.round(Math.min(16, Math.max(3, zoom)) * 10) / 10;
}

function clockAt(zone: string, now: number): { w: number; date: string; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const part = (type: string): string => parts.find((one) => one.type === type)?.value ?? '';
  return { w: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(part('weekday')) + 1, date: `${part('year')}-${part('month')}-${part('day')}`, minute: Number(part('hour')) * 60 + Number(part('minute')) };
}

const stillThisWeek = ({ r }: PlaceWidget, now: number): boolean => now >= r - DAY_MS && now <= r + 6 * DAY_MS;

function hoursOn(days: readonly PlaceDay[], date: string, w: number): PlaceSlot[] {
  const day = days.find((one) => one.d === date) ?? days.find((one) => one.w === w);
  return day && (day.d === undefined || day.d === date || !(day.x || day.o)) ? day.s : [];
}

export interface PlaceOpen { open: boolean; today: number; then?: { days: number; w: number; minute: number } }

export function placeOpen(widget: PlaceWidget, now: number): PlaceOpen | null {
  const { zone, days, gone } = widget;
  if (!zone || gone || days.length < 7 || !stillThisWeek(widget, now)) return null;
  const { w, date, minute } = clockAt(zone, now);
  const slotsOn = (offset: number): PlaceSlot[] => hoursOn(days, addDays(date, offset), ((w - 1 + offset + 7) % 7) + 1);
  const spans = [-1, 0, 1, 2, 3, 4, 5, 6, 7].flatMap((offset) => slotsOn(offset).map(([from, to]) => [from + offset * DAY_MINUTES, to + offset * DAY_MINUTES] as PlaceSlot)).sort((a, b) => a[0] - b[0]);
  const joined: PlaceSlot[] = [];
  for (const [from, to] of spans) {
    const last = joined.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else joined.push([from, to]);
  }
  const current = joined.find(([from, to]) => from <= minute && minute < to);
  const change = current ? current[1] : joined.find(([from]) => from > minute)?.[0];
  if (change === undefined || change >= 7 * DAY_MINUTES) return { open: Boolean(current), today: w };
  const ahead = Math.floor(change / DAY_MINUTES);
  const midnight = Boolean(current) && change % DAY_MINUTES === 0;
  const at = midnight ? ahead - 1 : ahead;
  return { open: Boolean(current), today: w, then: { days: at, w: ((w - 1 + at) % 7) + 1, minute: change - at * DAY_MINUTES } };
}

export function placeToday(widget: PlaceWidget, now: number): PlaceDay | null {
  const { zone, at, days } = widget;
  if (!stillThisWeek(widget, now) || (!zone && !at)) return null;
  const { w, date } = clockAt(zone ?? 'UTC', zone || !at ? now : now + (at[1] / 15) * 3_600_000);
  return days.find((day) => (day.d === undefined ? day.w === w : day.d === date)) ?? null;
}

export function morePlaceReviews({ q }: PlaceWidget): PlaceQuery | null {
  return q && q.c < PLACE_REVIEW_COUNTS[1] ? { ...q, c: PLACE_REVIEW_COUNTS[1] } : null;
}

export const withReviews = (held: PlaceWidget, { q, reviews }: PlaceWidget): PlaceWidget => ({ ...held, ...(q ? { q } : {}), reviews });
