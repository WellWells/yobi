import type { Cached } from './railCache';
import { nodeMode } from './railTypes';
import type { Journey, Leg, RailNode } from './railTypes';
import type { TraFare, TraFares } from './traFareSource';
import type { TraTrainOffers } from './traTrainOfferSource';

export const MAX_PRICED_PAIRS = 4;

interface Pair {
  from: RailNode;
  to: RailNode;
}

export function pairKey(pair: Pair): string {
  return `${pair.from}>${pair.to}`;
}

export async function byPair<T>(pairs: readonly Pair[], load: (from: RailNode, to: RailNode) => Promise<Cached<T>>, cap = MAX_PRICED_PAIRS): Promise<Map<string, T>> {
  const unique = [...new Map(pairs.map((pair) => [pairKey(pair), pair])).values()].slice(0, cap);
  const found = new Map<string, T>();
  await Promise.all(unique.map(async (pair) => {
    const result = await load(pair.from, pair.to).catch(() => null);
    if (result) found.set(pairKey(pair), result.value);
  }));
  return found;
}

export interface TraTicket extends Pair {
  type: string;
  fare: TraFare;
  km: number;
  business?: TraFare;
  unreserved?: TraFare;
  discounts?: string[];
}

export interface TraLoaders {
  fares: (from: RailNode, to: RailNode) => Promise<Cached<TraFares>>;
  offers: (from: RailNode, to: RailNode, unreserved: boolean) => Promise<Cached<TraTrainOffers>>;
}

export const MAX_OFFER_PAIRS = 2;

const PREMIUM_CLASS = '自強3000';

export interface TraPricing {
  tickets: Map<Journey, TraTicket>;
  legs: Map<Leg, TraFare & { km: number }>;
  tables: (Pair & { fares: TraFares })[];
}

export function isTraOnly(journey: Journey): boolean {
  return journey.legs.every((leg) => nodeMode(leg.from) === 'tra');
}

function ends(journey: Journey): Pair {
  return { from: journey.legs[0].from, to: (journey.legs.at(-1) as Leg).to };
}

export async function priceTra(journeys: readonly Journey[], loaders: TraLoaders, asked?: Pair): Promise<TraPricing> {
  const traOnly = journeys.filter(isTraOnly);
  const direct = traOnly.filter((j) => j.legs.length === 1);
  const mixedLegs = journeys.filter((j) => !isTraOnly(j)).flatMap((j) => j.legs.filter((leg) => nodeMode(leg.from) === 'tra'));
  const tablePairs = traOnly.length > 0 ? [...(asked ? [asked] : []), ...traOnly.map(ends)] : [];
  const premium = new Set(direct.filter((j) => j.legs[0].train.type === PREMIUM_CLASS).map((j) => pairKey(ends(j))));
  const [found, offers] = await Promise.all([
    byPair<TraFares>([...tablePairs, ...mixedLegs], loaders.fares),
    byPair<TraTrainOffers>(direct.map(ends), (from, to) => loaders.offers(from, to, premium.has(pairKey({ from, to }))), MAX_OFFER_PAIRS),
  ]);

  const tickets = new Map<Journey, TraTicket>();
  for (const journey of traOnly) {
    const pair = ends(journey);
    const table = found.get(pairKey(pair));
    if (!table) continue;
    const priced = journey.legs
      .map((leg) => ({ type: leg.train.type, fare: table.byType[leg.train.type] }))
      .filter((p): p is { type: string; fare: TraFare } => p.fare !== undefined);
    if (priced.length === 0) continue;
    const top = priced.reduce((best, p) => (p.fare.adult > best.fare.adult ? p : best));
    const ticket: TraTicket = { ...pair, type: top.type, fare: top.fare, km: table.km };
    if (journey.legs.length === 1) {
      const offer = offers.get(pairKey(pair))?.[journey.legs[0].train.no];
      if (offer?.fare) ticket.fare = offer.fare;
      if (offer?.unreserved) ticket.unreserved = offer.unreserved;
      if (offer?.discounts.length) ticket.discounts = offer.discounts;
      if (top.type === PREMIUM_CLASS && table.business) ticket.business = table.business;
    }
    tickets.set(journey, ticket);
  }

  const legs = new Map<Leg, TraFare & { km: number }>();
  for (const leg of mixedLegs) {
    const table = found.get(pairKey(leg));
    const fare = table?.byType[leg.train.type];
    if (table && fare) legs.set(leg, { ...fare, km: table.km });
  }

  const tables = [...new Map(tablePairs.map((pair) => [pairKey(pair), pair])).values()]
    .flatMap((pair) => {
      const fares = found.get(pairKey(pair));
      return fares ? [{ ...pair, fares }] : [];
    });
  return { tickets, legs, tables };
}
