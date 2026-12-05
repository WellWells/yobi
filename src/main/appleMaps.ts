import { userAgentForUrl } from './userAgent';
import { listingLines } from './mapPlaceFacts';

const MAX_REDIRECT_HOPS = 4;
const FETCH_TIMEOUT_MS = 20_000;
const PAGE_MAX_CHARS = 3_000_000;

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
  hours: string[];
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

const PLACE_KEYS = ['place-id', 'auid', 'address', 'll', 'coordinate'];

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

function shellState(html: string): Record<string, unknown> | null {
  const match = /<script\b[^>]*\bid=["']shell-props["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!match) return null;
  try {
    return asRecord(asRecord(JSON.parse(match[1]))?.initialState);
  } catch {
    return null;
  }
}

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

export function appleListingLines(place: ApplePlace): string[] {
  const { name, category, address, phone, website, hours } = place;
  return listingLines({ name, category, address, phone, website, hours });
}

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

export async function fetchApplePlace(url: string, hl: string): Promise<ApplePlace> {
  const page = await fetchPlacePage(url, hl);
  const place = parseApplePlace(page.html, page.url);
  if (!place) throw new Error('no place on the Apple Maps page — share a specific place, not a search');
  return place;
}
