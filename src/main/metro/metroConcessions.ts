import type { MetroNetwork, TicketPrice } from './metroTypes';

export type ConcessionKind = 'elderlyCard' | 'elderlySingle' | 'childCard' | 'childSingle';

export const CONCESSION_LABELS: Readonly<Record<ConcessionKind, string>> = {
  elderlyCard: '敬老／愛心卡',
  elderlySingle: '敬老／愛心單程票',
  childCard: '兒童卡（限發卡城市的兒童卡）',
  childSingle: '兒童單程票',
};

export const CONCESSION_TRANSFER_DISCOUNT_NTD = 4;

const RULES: Readonly<Record<MetroNetwork, readonly (readonly [RegExp, readonly ConcessionKind[]])[]>> = {
  trtc: [[/敬老/u, ['elderlyCard', 'elderlySingle']], [/兒童/u, ['childCard']]],
  tymc: [[/敬老/u, ['elderlyCard', 'elderlySingle']], [/兒童單程/u, ['childSingle']]],
  danhai: [[/敬老卡/u, ['elderlyCard']], [/優待單程票/u, ['elderlySingle']], [/兒童卡/u, ['childCard']]],
  ankeng: [[/敬老卡/u, ['elderlyCard']], [/優待單程票/u, ['elderlySingle']], [/兒童卡/u, ['childCard']]],
  sanying: [[/敬老卡/u, ['elderlyCard']], [/優待單程票/u, ['elderlySingle']], [/兒童卡/u, ['childCard']]],
  tmrt: [[/敬老/u, ['elderlyCard', 'elderlySingle']]],
  krtc: [[/社福/u, ['elderlyCard', 'elderlySingle']]],
  klrt: [[/社福/u, ['elderlyCard', 'elderlySingle']]],
};

export function legConcessions(network: MetroNetwork, tickets: readonly TicketPrice[] | undefined): Partial<Record<ConcessionKind, number>> {
  const out: Partial<Record<ConcessionKind, number>> = {};
  for (const ticket of tickets ?? []) {
    for (const [pattern, kinds] of RULES[network]) {
      if (!pattern.test(ticket.kind)) continue;
      for (const kind of kinds) out[kind] ??= ticket.ntd;
    }
  }
  return out;
}

export function concessionTotals(
  legs: readonly { network: MetroNetwork; tickets?: readonly TicketPrice[] }[],
  discountedTransfers: number,
): Record<string, number> {
  const perLeg = legs.map((leg) => legConcessions(leg.network, leg.tickets));
  const totals: Record<string, number> = {};
  for (const kind of Object.keys(CONCESSION_LABELS) as ConcessionKind[]) {
    const prices = perLeg.map((leg) => leg[kind]);
    if (prices.some((price) => price === undefined)) continue;
    const sum = (prices as number[]).reduce((a, b) => a + b, 0);
    const card = kind === 'elderlyCard' || kind === 'childCard';
    totals[CONCESSION_LABELS[kind]] = card ? sum - discountedTransfers * CONCESSION_TRANSFER_DISCOUNT_NTD : sum;
  }
  return totals;
}
