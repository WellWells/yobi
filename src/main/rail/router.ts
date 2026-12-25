import { TRANSFER_LINKS } from './stations';
import { nodeMode } from './railTypes';
import type { Journey, Leg, RailNode, RailTrain, TimeIs, TripSort } from './railTypes';

export const SAME_STATION_TRANSFER_MIN = 4;
export const MAX_TRANSFER_WAIT_MIN = 90;
export const SEARCH_WINDOW_MIN = 6 * 60;

export interface JourneyQuery {
  from: readonly RailNode[];
  to: readonly RailNode[];
  time: number;
  timeIs: TimeIs;
  sort: TripSort;
  limit: number;
  window?: number;
}

interface Departure {
  train: RailTrain;
  index: number;
  dep: number;
}

export function changeOptions(node: RailNode): { node: RailNode; minutes: number }[] {
  const options = [{ node, minutes: SAME_STATION_TRANSFER_MIN }];
  for (const link of TRANSFER_LINKS) {
    if (link.thsr === node) options.push({ node: link.tra, minutes: link.minutes });
    if (link.tra === node) options.push({ node: link.thsr, minutes: link.minutes });
  }
  return options;
}

function indexDepartures(trains: readonly RailTrain[]): Map<RailNode, Departure[]> {
  const byNode = new Map<RailNode, Departure[]>();
  for (const train of trains) {
    train.stops.forEach((stop, index) => {
      if (index === train.stops.length - 1) return;
      const list = byNode.get(stop.node) ?? [];
      list.push({ train, index, dep: stop.dep });
      byNode.set(stop.node, list);
    });
  }
  for (const list of byNode.values()) list.sort((a, b) => a.dep - b.dep);
  return byNode;
}

function bestArrival(train: RailTrain, index: number, to: ReadonlySet<RailNode>): { index: number; arr: number } | null {
  let best: { index: number; arr: number } | null = null;
  for (let i = index + 1; i < train.stops.length; i++) {
    const stop = train.stops[i];
    if (to.has(stop.node) && (!best || stop.arr < best.arr)) best = { index: i, arr: stop.arr };
  }
  return best;
}

function leg(train: RailTrain, from: number, to: number): Leg {
  return { train, from: train.stops[from].node, to: train.stops[to].node, dep: train.stops[from].dep, arr: train.stops[to].arr };
}

function journey(legs: Leg[]): Journey {
  return { legs, dep: legs[0].dep, arr: legs[legs.length - 1].arr, transfers: legs.length - 1 };
}

function dominates(a: Journey, b: Journey): boolean {
  const noWorse = a.dep >= b.dep && a.arr <= b.arr && a.transfers <= b.transfers;
  const better = a.dep > b.dep || a.arr < b.arr || a.transfers < b.transfers;
  return noWorse && better;
}

function compare(sort: TripSort, timeIs: TimeIs): (a: Journey, b: Journey) => number {
  const duration = (j: Journey) => j.arr - j.dep;
  if (sort === 'shortest') return (a, b) => duration(a) - duration(b) || a.arr - b.arr || a.transfers - b.transfers;
  if (sort === 'earliest_departure') return (a, b) => a.dep - b.dep || a.arr - b.arr;
  if (timeIs === 'arrive') return (a, b) => b.dep - a.dep || a.arr - b.arr || a.transfers - b.transfers;
  return (a, b) => a.arr - b.arr || b.dep - a.dep || a.transfers - b.transfers;
}

function inWindow(j: Journey, q: JourneyQuery): boolean {
  const window = q.window ?? SEARCH_WINDOW_MIN;
  if (q.timeIs === 'arrive') return j.arr <= q.time && j.arr >= q.time - window;
  return j.dep >= q.time && j.dep <= q.time + window;
}

function bestPerTrain(plans: readonly Journey[]): Journey[] {
  const byFirst = new Map<RailTrain, Journey>();
  for (const j of plans) {
    const held = byFirst.get(j.legs[0].train);
    if (!held || (j.arr - held.arr || j.transfers - held.transfers || held.dep - j.dep) < 0) byFirst.set(j.legs[0].train, j);
  }
  return [...byFirst.values()];
}

export function planJourneys(trains: readonly RailTrain[], q: JourneyQuery): Journey[] {
  const from = new Set(q.from);
  const to = new Set(q.to);
  const departures = indexDepartures(trains);
  const candidates: Journey[] = [];

  for (const origin of from) {
    for (const first of departures.get(origin) ?? []) {
      const direct = bestArrival(first.train, first.index, to);
      if (direct) candidates.push(journey([leg(first.train, first.index, direct.index)]));
      for (let k = first.index + 1; k < first.train.stops.length; k++) {
        const reached = first.train.stops[k];
        if (to.has(reached.node)) break;
        for (const option of changeOptions(reached.node)) {
          const earliest = reached.arr + option.minutes;
          for (const next of departures.get(option.node) ?? []) {
            if (next.dep < earliest) continue;
            if (next.dep > reached.arr + MAX_TRANSFER_WAIT_MIN) break;
            if (next.train === first.train) continue;
            const end = bestArrival(next.train, next.index, to);
            if (!end) continue;
            if (direct && end.arr >= direct.arr) continue;
            candidates.push(journey([leg(first.train, first.index, k), leg(next.train, next.index, end.index)]));
          }
        }
      }
    }
  }

  const windowed = candidates.filter((j) => inWindow(j, q));
  const mixes = [...new Set(windowed.map(journeyModes))];
  let plans = mixes.flatMap((mix) => [0, 1].flatMap((transfers) => bestPerTrain(windowed.filter((j) => j.transfers === transfers && journeyModes(j) === mix))));
  const nextTrain = q.sort === 'earliest_departure';
  plans = plans.filter((j) => !plans.some((other) => (
    journeyModes(other) === journeyModes(j) && dominates(other, j) && (!nextTrain || other.transfers < j.transfers)
  )));
  const order = compare(q.sort, q.timeIs);
  const picked = bestPerTrain(plans).sort(order).slice(0, Math.max(1, q.limit));
  for (const j of plans.sort(order)) {
    if (!picked.some((p) => journeyModes(p) === journeyModes(j))) picked.push(j);
  }
  return picked;
}

export function journeyModes(j: Journey): string {
  return [...new Set(j.legs.map((l) => nodeMode(l.from)))].join('>');
}
