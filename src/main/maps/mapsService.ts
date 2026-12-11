import type { Coordinate } from '../appleMaps';
import { distanceMeters } from '../mapGoogleMatch';
import {
  extractPlaceId, extractPlaceIdFromHtml, isMapsUrl, type MapReviewOptions, type MapReviewsResult, type PlaceRef,
} from '../mapReviews';
import { listIdOf, readSharedList, type SharedList } from './mapsList';
import { readRoute, settledId, type RouteAnswer, type RouteTime, type TravelMode, type Waypoint } from './mapsRoute';
import { SEARCH_PAGE_SIZE, WORLD, searchPage, type MapView } from './mapsSearch';
import { GOOGLE_ORIGIN, UNREADABLE, readMapsPage, readPreloaded, type MapsFetch } from './mapsSource';
import { placePhotosIn } from '../mapPlacePhotos';
import {
  featureIdOfCid, isFeatureId, parsePlaceDetails, placeLink, todaysHours,
  type MapsPlace, type PlaceDetails, type TodaysHours,
} from './placeNode';

export const NEAR_RADIUS_M = 2_000;
const EXTENT_TO_RADIUS = 8;
const SCATTERED_EXTENT_M = 1_000_000;
const SEARCH_PAGES_MAX = 3;
const OTHER_MATCHES_MAX = 4;
const COORDINATE = /^\s*\(?(-?\d{1,2}(?:\.\d+)?)\s*[,，]\s*(-?\d{1,3}(?:\.\d+)?)\)?\s*$/;

export interface MapsDeps {
  fetch: MapsFetch;
  reviews: (ref: PlaceRef, options: MapReviewOptions) => Promise<MapReviewsResult>;
  hl: () => string;
  now: () => Date;
}

export interface SearchRequest {
  query: string;
  near?: string;
  radiusMeters?: number;
  minRating?: number;
  minReviews?: number;
  openNow?: boolean;
  limit: number;
  offset: number;
}

export interface FoundPlace extends MapsPlace {
  distanceMeters: number | null;
}

export interface SearchResult {
  near: { name: string; address: string; link: string; radiusMeters: number } | null;
  places: FoundPlace[];
  checked: number;
  nextOffset: number | null;
}

export interface RouteRequest {
  stops: readonly string[];
  mode: TravelMode;
  time?: RouteTime;
}

export interface MapsService {
  search: (request: SearchRequest, signal?: AbortSignal) => Promise<SearchResult>;
  place: (input: string, signal?: AbortSignal) => Promise<{ place: PlaceDetails; others: MapsPlace[] }>;
  shown: (link: string, signal?: AbortSignal) => Promise<ShownPlace | null>;
  reviews: (input: string, options: Pick<MapReviewOptions, 'sort' | 'count'>, signal?: AbortSignal) => Promise<MapReviewsResult>;
  route: (request: RouteRequest, signal?: AbortSignal) => Promise<RouteAnswer>;
  list: (link: string, signal?: AbortSignal) => Promise<SharedList>;
}

export interface ShownPlace {
  place: PlaceDetails;
  today: TodaysHours | null;
  photos: string[];
}

interface Located {
  coordinate: Coordinate;
  name: string;
  address: string;
  link: string;
  extentMeters: number;
}

export function parseCoordinate(text: string): Coordinate | null {
  const match = COORDINATE.exec(text);
  if (!match) return null;
  const [lat, lng] = [Number(match[1]), Number(match[2])];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

function viewAround(centre: Coordinate, radius: number): MapView {
  const worldMeters = 40_075_016 * Math.cos((centre.lat * Math.PI) / 180);
  const zoom = Math.log2((worldMeters * 600) / (256 * 2 * radius));
  return { centre, zoom: Math.min(17, Math.max(8, Math.round(zoom))) };
}

function linkedId(url: string): string {
  const params = new URL(url).searchParams;
  const shared = params.get('ftid') ?? '';
  return featureIdOfCid(params.get('cid') ?? '') || (isFeatureId(shared) ? shared : '') || extractPlaceId(url);
}

function noSuchPlace(text: string): Error {
  return new Error(`Google Maps found no place for "${text}". Use a fuller name with its city, or an address.`);
}

export function createMapsService(deps: MapsDeps): MapsService {
  const { fetch } = deps;
  const options = (signal?: AbortSignal): { hl: string; now: Date; signal?: AbortSignal } => ({
    hl: deps.hl(), now: deps.now(), ...(signal ? { signal } : {}),
  });

  async function waypointOf(input: string, signal?: AbortSignal): Promise<Waypoint> {
    const text = input.trim();
    if (!/^https?:\/\//i.test(text)) return { text };
    if (!isMapsUrl(text)) throw new Error(`Not a Google Maps link: ${text}. Pass a Google Maps link, a name or an address.`);
    const known = linkedId(text);
    if (known) return { id: known };
    const page = await readMapsPage(fetch, text, signal);
    if (listIdOf(page.finalUrl)) throw new Error('This link is a saved list, not one place. Read it with maps_list.');
    const landed = new URL(page.finalUrl);
    const id = linkedId(page.finalUrl);
    if (id) return { id };
    const words = landed.searchParams.get('q') ?? landed.searchParams.get('query') ?? '';
    if (words.trim()) return { text: words.trim() };
    const fromPage = extractPlaceIdFromHtml(page.text);
    if (fromPage) return { id: fromPage };
    throw new Error('This link shows a map, not one place. Pass a place link, a name or an address.');
  }

  async function lookUp(text: string, signal?: AbortSignal): Promise<{ matches: MapsPlace[]; extentMeters: number }> {
    const page = await searchPage(fetch, text, WORLD, options(signal));
    const matches = page.entries.flatMap((entry) => entry ?? []);
    const found = { matches, extentMeters: matches.length === 1 ? page.extentMeters : 0 };
    const scattered = matches.length > 1 && page.extentMeters > SCATTERED_EXTENT_M;
    if (matches.length > 0 && !scattered) return found;
    const id = await settledId(fetch, text, deps.hl(), signal);
    if (!id) return found;
    const settled = await byId(id, signal);
    if (!scattered) return settled;
    const isArea = settled.extentMeters / EXTENT_TO_RADIUS > NEAR_RADIUS_M;
    return isArea ? { ...settled, matches: [...settled.matches, ...matches] } : found;
  }

  async function byId(id: string, signal?: AbortSignal): Promise<{ matches: PlaceDetails[]; extentMeters: number }> {
    const place = await detailsOf(id, signal);
    return { matches: [place], extentMeters: place.extentMeters };
  }

  async function shownOf(id: string, signal?: AbortSignal): Promise<ShownPlace> {
    const { hl, now } = options(signal);
    const page = `${GOOGLE_ORIGIN}/maps/place//data=!4m2!3m1!1s${id}?hl=${encodeURIComponent(hl)}`;
    const root = await readPreloaded(fetch, page, 'place', signal);
    const place = parsePlaceDetails(root, now);
    if (!place) throw new Error(UNREADABLE);
    return { place, today: todaysHours(root, now), photos: placePhotosIn(root) };
  }

  async function detailsOf(id: string, signal?: AbortSignal): Promise<PlaceDetails> {
    return (await shownOf(id, signal)).place;
  }

  async function locate(input: string, signal?: AbortSignal): Promise<Located> {
    const typed = parseCoordinate(input);
    if (typed) return { coordinate: typed, name: input.trim(), address: '', link: '', extentMeters: 0 };
    const waypoint = await waypointOf(input, signal);
    const linked = 'text' in waypoint ? parseCoordinate(waypoint.text) : null;
    if (linked) return { coordinate: linked, name: input.trim(), address: '', link: '', extentMeters: 0 };
    const found = 'id' in waypoint ? await byId(waypoint.id, signal) : await lookUp(waypoint.text, signal);
    const place = found.matches.find((match) => match.coordinate);
    if (!place?.coordinate) throw noSuchPlace(input);
    const { coordinate, name, address, link } = place;
    return { coordinate, name, address, link, extentMeters: found.extentMeters };
  }

  return {
    async search(request, signal) {
      const near = request.near?.trim() ? await locate(request.near, signal) : null;
      const radius = request.radiusMeters ?? Math.max(NEAR_RADIUS_M, Math.round((near?.extentMeters ?? 0) / EXTENT_TO_RADIUS));
      const view = near ? viewAround(near.coordinate, radius) : WORLD;
      const places: FoundPlace[] = [];
      const seen = new Set<string>();
      let offset = request.offset;
      let more = true;
      const fits = (place: FoundPlace): boolean => {
        if (near && (place.distanceMeters === null || place.distanceMeters > radius)) return false;
        if (request.minRating !== undefined && (place.rating ?? 0) < request.minRating) return false;
        if (request.minReviews !== undefined && (place.reviews ?? 0) < request.minReviews) return false;
        return !request.openNow || (place.openNow === true && !place.permanentlyClosed);
      };
      for (let pages = 0; pages < SEARCH_PAGES_MAX && more && places.length < request.limit; pages++) {
        const start = offset - (offset % SEARCH_PAGE_SIZE);
        const { entries } = await searchPage(fetch, request.query, view, { ...options(signal), offset: start });
        more = entries.length >= SEARCH_PAGE_SIZE;
        for (const entry of entries.slice(offset - start)) {
          if (places.length >= request.limit) {
            more = true;
            break;
          }
          offset++;
          if (!entry || seen.has(entry.id)) continue;
          seen.add(entry.id);
          const meters = near && entry.coordinate ? Math.round(distanceMeters(near.coordinate, entry.coordinate)) : null;
          const place = { ...entry, distanceMeters: meters };
          if (fits(place)) places.push(place);
        }
      }
      return {
        near: near ? { name: near.name, address: near.address, link: near.link, radiusMeters: radius } : null,
        places,
        checked: seen.size,
        nextOffset: more ? offset : null,
      };
    },

    async place(input, signal) {
      const waypoint = await waypointOf(input, signal);
      if ('id' in waypoint) return { place: await detailsOf(waypoint.id, signal), others: [] };
      const { matches } = await lookUp(waypoint.text, signal);
      if (matches.length === 0) throw noSuchPlace(input);
      return { place: await detailsOf(matches[0].id, signal), others: matches.slice(1, 1 + OTHER_MATCHES_MAX) };
    },

    async shown(link, signal) {
      const waypoint = await waypointOf(link, signal);
      if ('id' in waypoint) return shownOf(waypoint.id, signal);
      const { matches } = await lookUp(waypoint.text, signal);
      return matches.length === 1 ? shownOf(matches[0].id, signal) : null;
    },

    async reviews(input, { sort, count }, signal) {
      const waypoint = await waypointOf(input, signal);
      const found = 'id' in waypoint ? await detailsOf(waypoint.id, signal) : (await lookUp(waypoint.text, signal)).matches[0];
      if (!found) throw noSuchPlace(input);
      signal?.throwIfAborted();
      return deps.reviews({ placeId: found.id, place: found.name, placeUrl: placeLink(found.id) }, { sort, count, hl: deps.hl() });
    },

    async route({ stops, mode, time }, signal) {
      const waypoints = await Promise.all(stops.map((stop) => waypointOf(stop, signal)));
      return readRoute(fetch, waypoints, { mode, hl: deps.hl(), ...(time ? { time } : {}), ...(signal ? { signal } : {}) });
    },

    async list(link, signal) {
      const text = link.trim();
      if (!isMapsUrl(text)) throw new Error('Pass the list\'s Google Maps share link (https://maps.app.goo.gl/…).');
      const id = listIdOf(text) || listIdOf((await readMapsPage(fetch, text, signal)).finalUrl);
      if (!id) throw new Error('This link is not a saved list. For one place use maps_place.');
      return readSharedList(fetch, id, deps.hl(), signal);
    },
  };
}
