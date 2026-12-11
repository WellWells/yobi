import type { Coordinate } from '../appleMaps';
import { at, listAt, numberAt } from './googleJson';
import { GOOGLE_ORIGIN, UNREADABLE, readMapsJson, type MapsFetch } from './mapsSource';
import { parsePlace, type MapsPlace } from './placeNode';

export const SEARCH_PAGE_SIZE = 20;

export interface MapView {
  centre: Coordinate;
  zoom: number;
}

export const WORLD: MapView = { centre: { lat: 0, lng: 0 }, zoom: 2 };

export interface SearchPage {
  entries: (MapsPlace | null)[];
  extentMeters: number;
}

function searchParameter({ centre, zoom }: MapView, offset: number): string {
  return `!4m12!1m3!1d3826.902183192154!2d${centre.lng}!3d${centre.lat}!2m3!1f0!2f0!3f0!3m2!1i600!2i800!4f${zoom}`
    + `!7i${SEARCH_PAGE_SIZE}!8i${offset}!10b1!12m22!1m3!18b1!30b1!34e1!2m3!5m1!6e2!20e3!4b0!10b1!12b1!13b1!16b1!17m1!3e1`
    + '!20m3!5e2!6b1!14b1!46m1!1b0!96b1!19m4!2m3!1i360!2i120!4i8';
}

export function searchUrl(query: string, view: MapView, offset: number, hl: string): string {
  const params = new URLSearchParams({ tbm: 'map', authuser: '0', hl, q: query, pb: searchParameter(view, offset) });
  return `${GOOGLE_ORIGIN}/search?${params.toString()}`;
}

export async function searchPage(
  fetch: MapsFetch,
  query: string,
  view: MapView,
  options: { offset?: number; hl: string; now: Date; signal?: AbortSignal },
): Promise<SearchPage> {
  const root = await readMapsJson(fetch, searchUrl(query, view, options.offset ?? 0, options.hl), options.signal);
  if (!Array.isArray(at(root, 0))) throw new Error(UNREADABLE);
  const nodes = listAt(root, 0, 1).map((entry) => at(entry, 14)).filter(Array.isArray);
  return { entries: nodes.map((node) => parsePlace(node, options.now)), extentMeters: numberAt(root, 1, 0, 0) ?? 0 };
}
