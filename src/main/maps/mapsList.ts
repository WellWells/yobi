import type { Coordinate } from '../appleMaps';
import { at, listAt, numberAt, textAt } from './googleJson';
import { GOOGLE_ORIGIN, UNREADABLE, readMapsJson, type MapsFetch } from './mapsSource';
import { placeLink } from './placeNode';

const LIST_MAX = 500;

export interface SharedListPlace {
  name: string;
  note: string;
  address: string;
  coordinate: Coordinate | null;
  link: string;
}

export interface SharedList {
  title: string;
  description: string;
  places: SharedListPlace[];
}

export function listIdOf(url: string): string {
  const match = /\/placelists\/list\/([\w-]{15,})/.exec(url) ?? /!11m\d+(?:!\d+[a-z][^!]*)*?!2s([\w-]{15,})/.exec(url);
  return match?.[1] ?? '';
}

function featureIdOf(pair: unknown): string {
  const halves = [textAt(pair, 0), textAt(pair, 1)];
  if (!halves.every((half) => /^-?\d+$/.test(half))) return '';
  return halves.map((half) => `0x${BigInt.asUintN(64, BigInt(half)).toString(16)}`).join(':');
}

export function parseSharedList(root: unknown): SharedList | null {
  const list = at(root, 0);
  if (!Array.isArray(list)) return null;
  return {
    title: textAt(list, 4),
    description: textAt(list, 5),
    places: listAt(list, 8).flatMap((item) => {
      const name = textAt(item, 2);
      if (!name) return [];
      const lat = numberAt(item, 1, 5, 2);
      const lng = numberAt(item, 1, 5, 3);
      return [{
        name,
        note: textAt(item, 3),
        address: textAt(item, 1, 4),
        coordinate: lat === null || lng === null ? null : { lat, lng },
        link: placeLink(featureIdOf(at(item, 1, 6))),
      }];
    }),
  };
}

export async function readSharedList(fetch: MapsFetch, id: string, hl: string, signal?: AbortSignal): Promise<SharedList> {
  const pb = `!1m1!1s${id}!2e2!3e2!4i${LIST_MAX}!16b1`;
  const params = new URLSearchParams({ authuser: '0', hl, pb });
  const list = parseSharedList(await readMapsJson(fetch, `${GOOGLE_ORIGIN}/maps/preview/entitylist/getlist?${params.toString()}`, signal));
  if (!list) throw new Error(UNREADABLE);
  return list;
}
