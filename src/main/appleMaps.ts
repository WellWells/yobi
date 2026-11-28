/**
 * An Apple Maps place link, read without a browser: the place page carries the whole listing as
 * JSON (`<script id="shell-props">`, the page's own server-rendered state), so one plain GET gives
 * the name, address, coordinate, phone, website and weekly hours. Apple Maps carries almost no
 * reviews (three Tripadvisor snippets at most), so the review analysis runs on the same place found
 * on Google Maps (`mapGoogleMatch.ts`); this listing only finds it and is compared with it.
 * Read by the JSON's shape only, never by its words.
 */
import { userAgentForUrl } from './userAgent';
import { listingLines } from './mapPlaceFacts';

const MAX_REDIRECT_HOPS = 4;
const FETCH_TIMEOUT_MS = 20_000;
/** A place page is about 50–90 KB; anything far larger is not one. */
const PAGE_MAX_CHARS = 3_000_000;

/** Apple's weekday names in its hours JSON, Monday first, with the names the model is given. */
const WEEKDAYS = [
  ['MONDAY', 'Monday'], ['TUESDAY', 'Tuesday'], ['WEDNESDAY', 'Wednesday'], ['THURSDAY', 'Thursday'],
  ['FRIDAY', 'Friday'], ['SATURDAY', 'Saturday'], ['SUNDAY', 'Sunday'],
] as const;

export interface Coordinate {
  lat: number;
  lng: number;
}

export interface ApplePlace {
  name: string;
  address: string;
  coordinate: Coordinate | null;
  phone: string;
  website: string;
  category: string;
  /** One line per weekday, Monday first ("Tuesday: 11:00–16:00"); empty when Apple lists no hours. */
  hours: string[];
  /** The place page the link ended on. */
  placeUrl: string;
}

function parseUrl(url: string): URL | null {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

export function isAllowedAppleMapsHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'maps.apple' || host === 'maps.apple.com' || host === 'beta.maps.apple.com';
}

/** Query keys that make a root `maps.apple.com/?…` link one place rather than a search. */
const PLACE_KEYS = ['place-id', 'auid', 'address', 'll', 'coordinate'];

/**
 * A link to one Apple Maps place: the share button's short link (`maps.apple/p/…`), the place
 * page (`/place?place-id=…`, `?address=…&coordinate=…&name=…`) and the older `?auid=…`/`?ll=…`
 * form. A search or a guide is not a place.
 */
export function isAppleMapsUrl(url: string): boolean {
  const parsed = parseUrl(url);
  if (!parsed || !isAllowedAppleMapsHost(parsed.hostname)) return false;
  const path = parsed.pathname.toLowerCase();
  if (path.startsWith('/p/')) return path.length > 3;
  if (parsed.hostname.toLowerCase() === 'maps.apple') return false;
  if (path === '/place') return true;
  return (path === '/' || path === '') && PLACE_KEYS.some((key) => parsed.searchParams.has(key));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function isRecord(value: Record<string, unknown> | null): value is Record<string, unknown> {
  return value !== null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function coordinateOf(value: unknown): Coordinate | null {
  const record = asRecord(value);
  const lat = Number(record?.lat);
  const lng = Number(record?.lng);
  return record && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

function coordinateParam(value: string | null): Coordinate | null {
  const [lat, lng] = (value ?? '').split(',').map(Number);
  return Number.isFinite(lat) && Number.isFinite(lng) && (value ?? '').includes(',') ? { lat, lng } : null;
}

/** The first string of a list of `{ locale, stringValue }`. */
function localized(value: unknown): string {
  for (const item of asArray(value)) {
    const found = text(asRecord(item)?.stringValue);
    if (found) return found;
  }
  return '';
}

function clock(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const hh = hours === 24 ? 24 : hours % 24;
  return `${String(hh).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** `weeklyHours` lists the open days with their ranges in seconds after midnight; a missing day is closed. */
export function appleWeeklyHours(businessHours: unknown): string[] {
  const weekly = asArray(asRecord(businessHours)?.weeklyHours).map(asRecord).filter(isRecord);
  if (weekly.length === 0) return [];
  return WEEKDAYS.map(([key, name]) => {
    const ranges = weekly
      .filter((w) => asArray(w.day).includes(key))
      .flatMap((w) => asArray(w.timeRange).map(asRecord))
      .filter((r): r is Record<string, unknown> => r !== null && Number.isFinite(Number(r.from)) && Number.isFinite(Number(r.to)));
    if (ranges.length === 0) return `${name}: closed`;
    const spans = ranges.map((r) => {
      const from = Number(r.from);
      const to = Number(r.to);
      return from === 0 && to >= 86_400 ? 'open 24 hours' : `${clock(from)}–${clock(to)}`;
    });
    return `${name}: ${spans.join(', ')}`;
  });
}

/** The page's own state: the JSON in `<script id="shell-props">`, or null. */
function shellState(html: string): Record<string, unknown> | null {
  const match = /<script\b[^>]*\bid=["']shell-props["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!match) return null;
  try {
    return asRecord(asRecord(JSON.parse(match[1]))?.initialState);
  } catch {
    return null;
  }
}

/** The selected place's components by type (`COMPONENT_TYPE_ENTITY` → its first value). */
function placeComponents(state: Record<string, unknown> | null): { values: Map<string, Record<string, unknown>>; center: Coordinate | null } {
  const values = new Map<string, Record<string, unknown>>();
  const cache = asRecord(state?.placeCache);
  if (!cache) return { values, center: null };
  const selected = text(state?.selectedCardRef);
  const place = asRecord(cache[selected]) ?? asRecord(Object.values(cache)[0]);
  for (const component of asArray(place?.component).map(asRecord)) {
    const type = text(component?.type).replace(/^COMPONENT_TYPE_/, '');
    const first = asRecord(asArray(component?.value)[0]);
    if (type && first) values.set(type, first);
  }
  const sharded = asRecord(asRecord(place?.mapsId)?.shardedId);
  return { values, center: coordinateOf(sharded?.center) };
}

/**
 * The listing on an Apple Maps place page. The link's own `name`, `address` and `coordinate` fill
 * in whatever the page lacks (a dropped pin has no business entity); null when there is no name
 * and no address to look the place up by.
 */
export function parseApplePlace(html: string, pageUrl: string): ApplePlace | null {
  const { values, center } = placeComponents(shellState(html));
  const entity = asRecord(values.get('ENTITY')?.entity);
  const address = asRecord(values.get('ADDRESS_OBJECT')?.addressObject);
  const info = asRecord(values.get('PLACE_INFO')?.placeInfo);
  const containment = asRecord(asRecord(values.get('CONTAINMENT_PLACE')?.containmentPlace)?.containmentLine);
  const params = parseUrl(pageUrl)?.searchParams;

  const name = localized(entity?.name) || text(params?.get('name')) || text(params?.get('q'));
  const street = text(asArray(address?.formattedAddressLines)[0]) || text(params?.get('address'));
  if (!name && !street) return null;
  return {
    name,
    address: street,
    coordinate: coordinateOf(info?.center) ?? center ?? coordinateParam(params?.get('coordinate') ?? null) ?? coordinateParam(params?.get('ll') ?? null),
    phone: text(entity?.phoneNumberFormatted) || text(entity?.telephone),
    website: text(entity?.url),
    category: text(asArray(containment?.formatString)[0]),
    hours: appleWeeklyHours(values.get('BUSINESS_HOURS')?.businessHours),
    placeUrl: pageUrl,
  };
}

/** The listing as the lines the report is given. */
export function appleListingLines(place: ApplePlace): string[] {
  const { name, category, address, phone, website, hours } = place;
  return listingLines({ name, category, address, phone, website, hours });
}

/** Follows the link's redirects (short links and old forms all 301 to `/place`) and returns the page. */
async function fetchPlacePage(url: string, hl: string): Promise<{ url: string; html: string }> {
  let current = new URL(url.trim());
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    if (!isAllowedAppleMapsHost(current.hostname) || (current.protocol !== 'https:' && current.protocol !== 'http:')) {
      throw new Error(`not an Apple Maps URL: ${current.hostname}`);
    }
    const res = await fetch(current.href, {
      redirect: 'manual',
      headers: { 'User-Agent': userAgentForUrl(current.href), 'Accept-Language': hl, Accept: 'text/html' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current);
      continue;
    }
    if (!res.ok) throw new Error(`Apple Maps page returned HTTP ${res.status}`);
    const html = await res.text();
    if (html.length > PAGE_MAX_CHARS) throw new Error('Apple Maps page is too large');
    return { url: current.href, html };
  }
  throw new Error('Apple Maps link redirected too many times');
}

/** The Apple Maps listing behind `url`, in the `hl` language where Apple has one. */
export async function fetchApplePlace(url: string, hl: string): Promise<ApplePlace> {
  const page = await fetchPlacePage(url, hl);
  const place = parseApplePlace(page.html, page.url);
  if (!place) throw new Error('no place on the Apple Maps page — share a specific place, not a search');
  return place;
}
