import { NETWORK_INFO, NTMETRO_TRANSFER_DISCOUNT_NTD, TRANSFER_ALLOWANCE_MIN } from './metroNetworks';
import type { TransferLink } from './metroNetworks';
import { clockMinutes, DAY_MINUTES } from '../rail/railTime';
import { stationNode } from './metroTypes';
import type { LegQuote, MetroDeps, MetroNetwork, MetroStation, NetworkSource, QuoteWhen } from './metroTypes';

export interface PlanDeps extends MetroDeps {
  sources: Readonly<Record<MetroNetwork, NetworkSource>>;
  transfers: readonly TransferLink[];
  stationByCode: (network: MetroNetwork, code: string) => MetroStation | undefined;
}

interface LegPlan {
  network: MetroNetwork;
  from: MetroStation;
  to: MetroStation;
}

export interface PlannedLeg extends LegPlan {
  quote?: LegQuote;
  error?: string;
}

export interface PlannedOption {
  legs: PlannedLeg[];
  discounted: number;
  cardFare?: number;
  ticketFare?: number;
  ridingMin?: number;
  estimatedMin?: number;
}

const MAX_NETWORKS_PER_TRIP = 3;
const MAX_PLANS = 8;
export const MAX_OPTIONS = 3;

function networkPaths(from: MetroNetwork, to: MetroNetwork, links: readonly TransferLink[]): MetroNetwork[][] {
  const paths: MetroNetwork[][] = [];
  const walk = (path: MetroNetwork[]): void => {
    const last = path[path.length - 1];
    if (last === to) {
      paths.push(path);
      return;
    }
    if (path.length >= MAX_NETWORKS_PER_TRIP) return;
    const next = new Set(links.flatMap((link) => {
      if (link.a.network === last) return [link.b.network];
      if (link.b.network === last) return [link.a.network];
      return [];
    }));
    for (const network of next) if (!path.includes(network)) walk([...path, network]);
  };
  walk([from]);
  return paths.sort((a, b) => a.length - b.length);
}

function linksBetween(from: MetroNetwork, to: MetroNetwork, deps: PlanDeps): { out: MetroStation; in: MetroStation }[] {
  return deps.transfers.flatMap((link) => {
    const [x, y] = link.a.network === from && link.b.network === to ? [link.a, link.b]
      : link.b.network === from && link.a.network === to ? [link.b, link.a] : [undefined, undefined];
    const out = x && deps.stationByCode(x.network, x.code);
    const into = y && deps.stationByCode(y.network, y.code);
    return out && into ? [{ out, in: into }] : [];
  });
}

export function legPlans(start: MetroStation, end: MetroStation, deps: PlanDeps): LegPlan[][] {
  const plans: LegPlan[][] = [];
  const seen = new Set<string>();
  for (const path of networkPaths(start.network, end.network, deps.transfers)) {
    let partial: { legs: LegPlan[]; at: MetroStation }[] = [{ legs: [], at: start }];
    for (let i = 1; i < path.length; i++) {
      const choices = linksBetween(path[i - 1], path[i], deps);
      partial = partial.flatMap(({ legs, at }) => choices.map((link) => ({
        legs: [...legs, { network: path[i - 1], from: at, to: link.out }],
        at: link.in,
      })));
    }
    for (const { legs, at } of partial) {
      const all = [...legs, { network: end.network, from: at, to: end }].filter((leg) => leg.from !== leg.to);
      if (all.length === 0) continue;
      const key = all.map((leg) => `${stationNode(leg.from)}>${stationNode(leg.to)}`).join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      plans.push(all);
    }
  }
  return plans;
}

function isAt(station: MetroStation, side: TransferLink['a']): boolean {
  return station.network === side.network && station.codes.includes(side.code);
}

function discountedTransfers(legs: readonly LegPlan[], links: readonly TransferLink[]): number {
  let count = 0;
  for (let i = 1; i < legs.length; i++) {
    const out = legs[i - 1].to;
    const into = legs[i].from;
    const link = links.find((l) => (isAt(out, l.a) && isAt(into, l.b)) || (isAt(out, l.b) && isAt(into, l.a)));
    if (link?.cardDiscount) count++;
  }
  return count;
}

function sum(values: readonly (number | undefined)[]): number | undefined {
  return values.every((value): value is number => typeof value === 'number') ? values.reduce((a, b) => a + b, 0) : undefined;
}

const UNTIMED_CHANGE = 'No departures are listed for this leg: the ride time or the next train of the leg before it is not known, so neither is when the rider gets here.';
const UNWAITED_CHANGE = 'These departures are counted without the wait for the leg before, whose trains at that time are not known: the first of them may leave before the rider is here.';
const ROUGH_CHANGE = 'These departures are counted with the ride time of the quickest way on the leg before; its direct trains may take longer, and the first of these may then be missed.';

interface Arrival {
  minutes: number;
  waited: boolean;
}

function arrivalOf({ departures, minutes, headway }: LegQuote, at: QuoteWhen): Arrival | null {
  const [next] = departures ?? [];
  const arrives = next?.arrive !== undefined ? clockMinutes(next.arrive) : next && minutes !== undefined ? clockMinutes(next.time) + minutes : Number.NaN;
  if (Number.isFinite(arrives)) return { minutes: arrives < at.minutes ? arrives + DAY_MINUTES : arrives, waited: true };
  if (minutes === undefined) return null;
  if (headway) return { minutes: at.minutes + Math.max(headway.offPeak, headway.peak ?? 0, headway.late ?? 0) + minutes, waited: true };
  return at.isNow ? null : { minutes: at.minutes + minutes, waited: false };
}

async function quotePlan(plan: readonly LegPlan[], when: QuoteWhen, deps: PlanDeps): Promise<PlannedOption> {
  const legs: PlannedLeg[] = [];
  let at: QuoteWhen = when;
  let timed = true;
  let waited = true;
  let rough = false;
  for (const leg of plan) {
    try {
      const asked = await deps.sources[leg.network].quote(leg.from, leg.to, at, deps);
      const { departures, ...quote } = asked;
      const unsure = !departures?.length ? undefined : !timed ? UNTIMED_CHANGE : !waited ? UNWAITED_CHANGE : rough ? ROUGH_CHANGE : undefined;
      legs.push({
        ...leg,
        quote: { ...quote, ...(departures && timed ? { departures } : {}), ...(unsure ? { caution: unsure } : {}) },
      });
      const arrival: Arrival | null = timed ? arrivalOf(asked, at) : null;
      timed = arrival !== null;
      waited &&= arrival?.waited ?? true;
      rough ||= asked.quickest !== undefined && asked.departures?.[0]?.arrive === undefined;
      at = { date: at.date, minutes: (arrival?.minutes ?? at.minutes) + TRANSFER_ALLOWANCE_MIN, isNow: false };
    } catch (err) {
      legs.push({ ...leg, error: err instanceof Error ? err.message : String(err) });
      timed = false;
      at = { ...at, isNow: false };
    }
  }
  const discounted = discountedTransfers(plan, deps.transfers);
  const fares = legs.map((leg) => leg.quote?.fare);
  const card = sum(fares);
  const ticket = sum(legs.map((leg) => leg.quote?.singleTicket ?? leg.quote?.fare));
  const riding = sum(legs.map((leg) => leg.quote?.minutes));
  return {
    legs,
    discounted,
    ...(card !== undefined ? { cardFare: card - discounted * NTMETRO_TRANSFER_DISCOUNT_NTD } : {}),
    ...(ticket !== undefined ? { ticketFare: ticket } : {}),
    ...(riding !== undefined ? { ridingMin: riding, estimatedMin: riding + (legs.length - 1) * TRANSFER_ALLOWANCE_MIN } : {}),
  };
}

function byQuickest(a: PlannedOption, b: PlannedOption): number {
  const failed = (o: PlannedOption): number => o.legs.filter((leg) => leg.error).length;
  return failed(a) - failed(b)
    || (a.estimatedMin ?? Infinity) - (b.estimatedMin ?? Infinity)
    || a.legs.length - b.legs.length
    || (a.cardFare ?? Infinity) - (b.cardFare ?? Infinity);
}

export async function planMetroTrip(
  starts: readonly MetroStation[],
  ends: readonly MetroStation[],
  when: QuoteWhen,
  deps: PlanDeps,
): Promise<PlannedOption[]> {
  const pairs = starts.flatMap((start) => ends.map((end) => [start, end] as const))
    .filter(([start, end]) => NETWORK_INFO[start.network].region === NETWORK_INFO[end.network].region);
  if (pairs.length === 0) {
    throw new Error('The two stations are on metro systems in different cities; no metro trip joins them (use rail_trip for THSR/TRA between cities).');
  }
  if (pairs.every(([start, end]) => start === end || start.zh === end.zh)) throw new Error('The start and the destination are the same station.');
  const seen = new Set<string>();
  const plans = pairs.flatMap(([start, end]) => (start.zh === end.zh ? [] : legPlans(start, end, deps)))
    .filter((plan) => {
      const key = plan.map((leg) => `${stationNode(leg.from)}>${stationNode(leg.to)}`).join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.length - b.length)
    .slice(0, MAX_PLANS);
  if (plans.length === 0) throw new Error('No metro route joins these two stations.');
  const options = await Promise.all(plans.map((plan) => quotePlan(plan, when, deps)));
  if (options.every((option) => option.legs.every((leg) => leg.error))) {
    const first = options[0].legs.find((leg) => leg.error)?.error ?? 'unknown error';
    throw new Error(`The operators' sites did not answer: ${first}`);
  }
  return options.sort(byQuickest).slice(0, MAX_OPTIONS);
}
