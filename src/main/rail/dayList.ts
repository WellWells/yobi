import { TIMETABLE_MAX_ROWS, type TimetableFare, type TimetableGap, type TimetableLeg, type TimetableQuery, type TimetableRow, type TimetableWidget } from '../../shared/widgets/timetable';
import type { Cached } from './railCache';
import { byPair, pairKey, priceTra, type TraLoaders, type TraTicket } from './railFares';
import type { LegLive } from './railFormat';
import { planJourneys } from './router';
import { DAY_MINUTES } from './railTime';
import { nodeMode } from './railTypes';
import type { Journey, Leg, RailMode, RailNode, RailTrain, TimeIs } from './railTypes';
import { stationName } from './stations';
import type { ThsrSearchResult } from './thsrWebSource';

const byDeparture = (a: Journey, b: Journey): number => a.dep - b.dep || a.arr - b.arr || a.legs[0].train.no.localeCompare(b.legs[0].train.no);

export function directTrains(trains: readonly RailTrain[], from: readonly RailNode[], to: readonly RailNode[]): Journey[] {
  const found: Journey[] = [];
  for (const train of trains) {
    const first = train.stops.findIndex((stop) => from.includes(stop.node));
    const end = train.stops.findIndex((stop, i) => first >= 0 && i > first && to.includes(stop.node));
    if (end < 0) continue;
    const board = train.stops.slice(0, end).filter((stop) => from.includes(stop.node)).at(-1)!;
    const { node, arr } = train.stops[end];
    found.push({ legs: [{ train, from: board.node, to: node, dep: board.dep, arr }], dep: board.dep, arr, transfers: 0 });
  }
  return found.sort(byDeparture);
}

function callsOf({ train, from, to, dep }: Leg, indexOf: (name: string) => number): Pick<TimetableLeg, 'i' | 'z'> {
  const on = train.stops.findIndex((stop) => stop.node === from && stop.dep === dep);
  const off = train.stops.findIndex((stop, i) => i > on && stop.node === to);
  if (on < 0 || off < 0) return {};
  let left = dep;
  const i = train.stops.slice(on + 1, off).flatMap((stop) => {
    const call = [indexOf(stationName(stop.node)), stop.arr - left, stop.dep - stop.arr];
    left = stop.dep;
    return call;
  });
  if (i.some((one) => one < 0) || left > train.stops[off].arr) return {};
  return { i, ...(off < train.stops.length - 1 ? { z: indexOf(stationName(train.stops[train.stops.length - 1].node)) } : {}) };
}

const ridden = (journey: Journey): string => journey.legs.map(({ train, dep }) => `${train.mode}${train.no}@${dep}`).join();

export function dayJourneys(trains: readonly RailTrain[], from: readonly RailNode[], to: readonly RailNode[], plans: readonly Journey[] = []): Journey[] {
  const direct = directTrains(trains, from, to);
  const listed = direct.length > 0 ? direct
    : planJourneys(trains, { from, to, time: 0, timeIs: 'depart', sort: 'earliest_arrival', limit: TIMETABLE_MAX_ROWS, window: 2 * DAY_MINUTES }).sort(byDeparture);
  const held = new Set(listed.map(ridden));
  const named = plans.filter((plan) => plan.transfers > 0 && !held.has(ridden(plan)));
  return [...listed.slice(0, TIMETABLE_MAX_ROWS - named.length), ...named].sort(byDeparture);
}

interface DayListInput {
  query: TimetableQuery;
  names: [string, string];
  readAt: number;
  opensAt?: number;
  timeIs: TimeIs;
  journeys: readonly Journey[];
  ticketOf: (journey: Journey) => TraTicket | undefined;
  liveOf: (leg: Leg) => LegLive;
  gaps: readonly TimetableGap[];
}

function indexed<T>(): { all: T[]; of: (value: T) => number } {
  const all: T[] = [];
  const seen = new Map<string, number>();
  return {
    all,
    of: (value) => {
      const key = JSON.stringify(value);
      const held = seen.get(key);
      if (held !== undefined) return held;
      seen.set(key, all.length);
      return all.push(value) - 1;
    },
  };
}

function fareOf(journey: Journey, input: DayListInput): TimetableFare | null {
  if (journey.legs.length > 1) return null;
  const ticket = input.ticketOf(journey);
  if (ticket) {
    return {
      a: ticket.fare.adult, h: ticket.fare.half,
      ...(ticket.business ? { b: ticket.business.adult } : {}), ...(ticket.unreserved ? { u: ticket.unreserved.adult } : {}),
    };
  }
  const { fares } = input.liveOf(journey.legs[0]);
  return fares ? { a: fares.standard[0], h: fares.standard[1], b: fares.business[0], u: fares.unreserved[0] } : null;
}

export interface DayTrains {
  trains: readonly RailTrain[];
  from: RailNode[];
  to: RailNode[];
  date: string;
  mode: TimetableQuery['m'];
  gaps: readonly TimetableGap[];
  wholeLineOnly: boolean;
  readAt: number;
  opensAt?: number;
  timeIs: TimeIs;
  plans?: readonly Journey[];
  lives?: ReadonlyMap<Leg, LegLive>;
}

interface FareSources {
  tra: TraLoaders;
  thsr: (from: RailNode, to: RailNode) => Promise<Cached<ThsrSearchResult>>;
}

export async function listDay(day: DayTrains, sources: FareSources): Promise<TimetableWidget | null> {
  const { from, to } = day;
  const journeys = dayJourneys(day.trains, from, to, day.plans);
  const direct = journeys.filter((j) => j.transfers === 0);
  const [{ tickets }, searches] = await Promise.all([
    priceTra(direct, sources.tra),
    byPair(direct.flatMap((j) => j.legs).filter((leg) => leg.train.mode === 'thsr'), sources.thsr),
  ]);
  const serves = (o: TimetableGap['o']): boolean => direct.length === 0 || [from, to].every((nodes) => nodes.some((node) => nodeMode(node) === o));
  const gaps = day.gaps.filter((gap) => serves(gap.o));
  if (direct.length === 0 && day.wholeLineOnly) gaps.push({ o: 'thsr', g: 'partial' });
  const late = new Map([...(day.lives ?? [])].flatMap(([leg, live]) => (live.delay ? [[leg.train, live] as const] : [])));
  const liveOf = (leg: Leg): LegLive => {
    const search = searches.get(pairKey(leg));
    const { delay, delayReadAt } = late.get(leg.train) ?? {};
    return { ...(search?.fares ? { fares: search.fares } : {}), ...(search ? { discounts: search.discounts[leg.train.no] } : {}), ...(delay ? { delay, delayReadAt } : {}) };
  };
  const priced = (j: Journey): boolean => tickets.has(j) || liveOf(j.legs[0]).fares !== undefined;
  for (const mode of ['thsr', 'tra'] satisfies RailMode[]) {
    const rows = direct.filter((j) => j.legs[0].train.mode === mode);
    if (rows.length > 0 && !rows.some(priced)) gaps.push({ o: mode, g: 'fares' });
  }
  return timetableOf({
    query: { k: 'timetable', from, to, d: day.date, m: day.mode }, names: [stationName(from[0]), stationName(to[0])], readAt: day.readAt,
    opensAt: day.opensAt, timeIs: day.timeIs, journeys, ticketOf: (j) => tickets.get(j), liveOf, gaps,
  });
}

function timetableOf(input: DayListInput): TimetableWidget | null {
  if (input.journeys.length === 0) return null;
  const stations = indexed<string>();
  const fares = indexed<TimetableFare>();
  const rows = input.journeys.map((journey): TimetableRow => {
    const [first] = journey.legs;
    const legs = journey.legs.map((leg) => ({
      o: leg.train.mode, n: leg.train.no, y: leg.train.type, d: leg.dep, a: leg.arr, f: stations.of(stationName(leg.from)), t: stations.of(stationName(leg.to)),
      ...callsOf(leg, stations.of),
    }));
    const fare = fareOf(journey, input);
    const live = input.liveOf(first);
    const discounts = input.ticketOf(journey)?.discounts ?? live.discounts ?? [];
    const direct = journey.legs.length === 1;
    const { i, z, ...trip } = legs[0];
    return {
      ...trip, ...(direct ? { ...(i ? { i } : {}), ...(z !== undefined ? { z } : {}) } : {}), a: journey.arr, t: legs[legs.length - 1].t,
      ...(fare ? { p: fares.of(fare) } : {}),
      ...(direct && discounts.length > 0 ? { c: discounts.slice(0, 6).map((one) => one.slice(0, 60)) } : {}),
      ...(direct && first.train.note ? { h: first.train.note.slice(0, 200) } : {}),
      ...(direct && live.delay && live.delay.minutes > 0 ? { l: live.delay.minutes, la: live.delayReadAt ?? input.readAt } : {}),
      ...(direct ? {} : { x: legs }),
    };
  });
  const gaps = new Map([...input.gaps].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).map((gap) => [`${gap.o}:${gap.g}`, gap]));
  return {
    k: 'timetable', v: 1, q: input.query, n: input.names, r: input.readAt,
    ...(input.opensAt !== undefined ? { at: input.opensAt } : {}), ...(input.timeIs === 'arrive' && input.opensAt !== undefined ? { by: 1 as const } : {}),
    s: stations.all, e: fares.all, w: rows, ...(gaps.size > 0 ? { g: [...gaps.values()] } : {}),
  };
}
