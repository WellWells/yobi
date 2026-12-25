import { at, listAt, numberAt, textAt } from './googleJson';
import { GOOGLE_ORIGIN, UNREADABLE, readPageAnswer, type PageAnswerFetch } from './mapsSource';
import { placeLink } from './placeNode';

export const TRAVEL_MODES = { drive: 0, scooter: 9, transit: 3, walk: 2, bike: 1 } as const;
export type TravelMode = keyof typeof TRAVEL_MODES;

export type Waypoint = { text: string } | { id: string };

export interface RouteTime {
  kind: 'depart' | 'arrive';
  wallSeconds: number;
}

export interface Ride {
  line: string;
  vehicle: string;
  headsign: string;
  from: string;
  to: string;
  departs: string;
  arrives: string;
  stops: number | null;
  exit: string;
}

export interface RouteStep {
  minutes: number;
  meters: number | null;
  ride: Ride | null;
}

export interface RouteLeg {
  minutes: number;
  meters: number | null;
  steps: RouteStep[];
}

export interface Trip {
  via: string;
  meters: number | null;
  minutes: number;
  trafficMinutes: [number, number] | null;
  departs: string;
  arrives: string;
  fare: string;
  legs: RouteLeg[];
}

export interface RouteStop {
  name: string;
  address: string;
  link: string;
}

export interface RouteAnswer {
  stops: RouteStop[];
  trips: Trip[];
  minutesByMode: Partial<Record<TravelMode, number>>;
  link: string;
}

const RIDE_STEP = 3;
const CHIP = { line: 5, trainNumber: 6, headsign: 7 } as const;
const CANDIDATES_SHOWN = 5;

export function wallSeconds(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(value.trim());
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute));
  const valid = date.getUTCMonth() === month - 1 && date.getUTCDate() === day && date.getUTCHours() === hour && minute < 60;
  return valid ? date.getTime() / 1_000 : null;
}

export function routeUrl(stops: readonly Waypoint[], mode: TravelMode, time?: RouteTime): string {
  const path = stops.map((stop) => ('id' in stop ? '' : encodeURIComponent(stop.text))).join('/');
  const body = stops.map((stop) => ('id' in stop ? `!1m2!1m1!1s${stop.id}` : '!1m0')).join('')
    + (time ? `!2m3!6e${time.kind === 'arrive' ? 1 : 0}!7e2!8j${time.wallSeconds}` : '')
    + `!3e${TRAVEL_MODES[mode]}`;
  const fields = body.split('!').length - 1;
  return `${GOOGLE_ORIGIN}/maps/dir/${path}/data=!4m${fields + 1}!4m${fields}${body}`;
}

function minutesOf(seconds: number | null): number {
  return Math.round((seconds ?? 0) / 60);
}

function localTime(node: unknown): string {
  const epoch = numberAt(node, 0);
  if (epoch === null) return '';
  return new Date((epoch + (numberAt(node, 3) ?? 0)) * 1_000).toISOString().slice(0, 16).replace('T', ' ');
}

function chipText(chips: readonly unknown[], kind: number): string {
  return chips.filter((chip) => at(chip, 0) === kind).map((chip) => textAt(chip, 1, 0)).find(Boolean) ?? '';
}

function parseStep(step: unknown): RouteStep {
  const summary = at(step, 0);
  const base = { minutes: minutesOf(numberAt(summary, 3, 0)), meters: numberAt(summary, 2, 0) };
  if (at(summary, 0) !== RIDE_STEP) return { ...base, ride: null };
  const chips = listAt(summary, 14);
  const [from, to] = [at(step, 5, 0), at(step, 5, 1)];
  return {
    ...base,
    ride: {
      line: [chipText(chips, CHIP.line), chipText(chips, CHIP.trainNumber)].filter(Boolean).join(' '),
      vehicle: chips.map((chip) => textAt(chip, 2, 3)).find(Boolean) ?? '',
      headsign: chipText(chips, CHIP.headsign),
      from: textAt(from, 0),
      to: textAt(to, 0),
      departs: localTime(at(from, 3)),
      arrives: localTime(at(to, 2)),
      stops: numberAt(step, 5, 2),
      exit: textAt(to, 11),
    },
  };
}

function parseTrip(trip: unknown): Trip {
  const summary = at(trip, 0);
  const fastest = numberAt(summary, 10, 4, 0);
  const slowest = numberAt(summary, 10, 4, 1);
  return {
    via: textAt(summary, 1),
    meters: numberAt(summary, 2, 0),
    minutes: minutesOf(numberAt(summary, 10, 0, 0) ?? numberAt(summary, 3, 0)),
    trafficMinutes: fastest === null || slowest === null ? null : [minutesOf(fastest), minutesOf(slowest)],
    departs: localTime(at(summary, 5, 0)),
    arrives: localTime(at(summary, 5, 1)),
    fare: numberAt(summary, 11, 0) === null ? '' : `${numberAt(summary, 11, 0)} ${textAt(summary, 11, 2)}`.trim(),
    legs: listAt(trip, 1).map((leg) => ({
      minutes: minutesOf(numberAt(leg, 0, 10, 0, 0) ?? numberAt(leg, 0, 3, 0)),
      meters: numberAt(leg, 0, 2, 0),
      steps: listAt(leg, 1).map(parseStep),
    })),
  };
}

function parseStop(waypoint: unknown): RouteStop {
  return { name: textAt(waypoint, 1, 1), address: textAt(waypoint, 1, 2), link: placeLink(textAt(waypoint, 0, 1)) };
}

function noRouteReason(waypoints: readonly unknown[], asked: readonly Waypoint[]): string {
  const unsettled = waypoints.flatMap((waypoint, index) => {
    if (textAt(waypoint, 0, 0, 1) || numberAt(waypoint, 0, 0, 2, 2) !== null) return [];
    const stop = asked[index];
    const name = stop && 'text' in stop ? stop.text : textAt(waypoint, 0, 0, 0);
    return [{ name, candidates: listAt(waypoint, 1).map(parseStop).filter((candidate) => candidate.name) }];
  });
  const missing = unsettled.filter(({ candidates }) => candidates.length === 0);
  if (missing.length > 0) {
    return `Google Maps does not know ${missing.map(({ name }) => `"${name}"`).join(' or ')}. Use a fuller name with its city, an address, or a link from maps_search.`;
  }
  if (unsettled.length > 0) {
    const choices = unsettled.map(({ name, candidates }) =>
      `"${name}": ${candidates.slice(0, CANDIDATES_SHOWN).map((place) => `${place.name} (${place.address}) ${place.link}`).join('; ')}`);
    return `More than one place matches. Call again with the link of the right one. ${choices.join(' | ')}`;
  }
  return 'Google Maps has no route between these places by this way of travelling. Try another mode.';
}

export function parseRoute(root: unknown, asked: readonly Waypoint[], link: string): RouteAnswer {
  const waypoints = listAt(root, 0, 0);
  if (waypoints.length === 0) throw new Error(UNREADABLE);
  const trips = listAt(root, 0, 1);
  if (trips.length === 0) throw new Error(noRouteReason(waypoints, asked));
  const minutesByMode: RouteAnswer['minutesByMode'] = {};
  for (const entry of listAt(root, 0, 20)) {
    const mode = (Object.keys(TRAVEL_MODES) as TravelMode[]).find((name) => TRAVEL_MODES[name] === at(entry, 0, 0));
    const seconds = numberAt(entry, 2, 0);
    if (mode && seconds && at(entry, 1) === 0) minutesByMode[mode] = minutesOf(seconds);
  }
  return { stops: waypoints.map((waypoint) => parseStop(at(waypoint, 0))), trips: trips.map(parseTrip), minutesByMode, link };
}

function readDirections(pageAnswer: PageAnswerFetch, link: string, mode: TravelMode, hl: string, signal?: AbortSignal): Promise<unknown[]> {
  const question = { kind: 'directions', about: `!20m\\d+!1e${TRAVEL_MODES[mode]}!` } as const;
  return readPageAnswer(pageAnswer, `${link}?hl=${encodeURIComponent(hl)}`, question, signal);
}

export async function readRoute(
  pageAnswer: PageAnswerFetch,
  stops: readonly Waypoint[],
  options: { mode: TravelMode; time?: RouteTime; hl: string; signal?: AbortSignal },
): Promise<RouteAnswer> {
  const link = routeUrl(stops, options.mode, options.time);
  return parseRoute(await readDirections(pageAnswer, link, options.mode, options.hl, options.signal), stops, link);
}

export async function settledId(pageAnswer: PageAnswerFetch, text: string, hl: string, signal?: AbortSignal): Promise<string> {
  const [stop] = listAt(await readDirections(pageAnswer, routeUrl([{ text }, { text }], 'drive'), 'drive', hl, signal), 0, 0);
  if (stop === undefined) throw new Error(UNREADABLE);
  return textAt(stop, 0, 0, 1);
}
