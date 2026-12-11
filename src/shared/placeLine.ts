export const PLACE_FLOW_ID = 'builtin-place';

export type PlaceAction = 'analyze' | 'photos';

export interface PlaceLine {
  link: string;
  action: PlaceAction | null;
}

const ACTIONS: readonly PlaceAction[] = ['analyze', 'photos'];

const APPLE_PLACE_KEYS = ['place-id', 'auid', 'address', 'll', 'coordinate'];

export function parseHttpUrl(url: string): URL | null {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

export function isMapsUrl(url: string): boolean {
  const parsed = parseHttpUrl(url);
  if (!parsed) return false;
  const host = parsed.hostname.toLowerCase();
  if (host === 'maps.app.goo.gl' || host === 'maps.google.com') return true;
  const isGoogle = host === 'google.com' || host.endsWith('.google.com');
  return isGoogle && parsed.pathname.toLowerCase().startsWith('/maps');
}

export function isAllowedAppleMapsHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'maps.apple' || host === 'maps.apple.com' || host === 'beta.maps.apple.com';
}

export function isAppleMapsUrl(url: string): boolean {
  const parsed = parseHttpUrl(url);
  if (!parsed || !isAllowedAppleMapsHost(parsed.hostname)) return false;
  const path = parsed.pathname.toLowerCase();
  if (path.startsWith('/p/')) return path.length > 3;
  if (parsed.hostname.toLowerCase() === 'maps.apple') return false;
  if (path === '/place') return true;
  return (path === '/' || path === '') && APPLE_PLACE_KEYS.some((key) => parsed.searchParams.has(key));
}

export function isPlaceLink(url: string): boolean {
  return isMapsUrl(url) || isAppleMapsUrl(url);
}

export function placeButtonLine(link: string, action: PlaceAction): string {
  return `${link} ${action}`;
}

export function placeLineOf(text: string): PlaceLine | null {
  const [link, ...rest] = text.trim().split(/\s+/);
  if (!link || !isPlaceLink(link)) return null;
  if (rest.every((word) => word === link)) return { link, action: null };
  const action = rest.length === 1 ? ACTIONS.find((known) => known === rest[0]) : undefined;
  return action ? { link, action } : null;
}

export interface TurnPlace {
  u: string;
  a: PlaceAction[];
}

export function readPlaceButtons(raw: unknown): { link: string; actions: PlaceAction[] } | null {
  const { u, a } = (raw ?? {}) as Partial<Record<keyof TurnPlace, unknown>>;
  const place = typeof u === 'string' ? placeLineOf(u) : null;
  const actions = Array.isArray(a) ? ACTIONS.filter((action) => a.includes(action)) : [];
  return place && place.action === null && actions.length > 0 ? { link: place.link, actions } : null;
}
