import type { TicketNumber } from './invoiceNumbers';

export type PrizeId = 'special' | 'grand' | 'first' | 'second' | 'third' | 'fourth' | 'fifth' | 'sixth' | 'extraSixth';

export const PRIZES: Readonly<Record<PrizeId, { name: string; amount: number }>> = {
  special: { name: '特別獎', amount: 10_000_000 },
  grand: { name: '特獎', amount: 2_000_000 },
  first: { name: '頭獎', amount: 200_000 },
  second: { name: '二獎', amount: 40_000 },
  third: { name: '三獎', amount: 10_000 },
  fourth: { name: '四獎', amount: 4_000 },
  fifth: { name: '五獎', amount: 1_000 },
  sixth: { name: '六獎', amount: 200 },
  extraSixth: { name: '增開六獎', amount: 200 },
};

export const TAIL_PRIZES: readonly (readonly [number, PrizeId])[] = [
  [8, 'first'], [7, 'second'], [6, 'third'], [5, 'fourth'], [4, 'fifth'], [3, 'sixth'],
];

export interface WinningNumbers {
  special: string;
  grand: string;
  first: readonly string[];
  extraSixth: readonly string[];
}

export interface TicketMatch {
  status: 'won' | 'maybe' | 'none';
  prize?: PrizeId;
  matched?: string;
  atLeast?: boolean;
  checkFull?: PrizeId[];
}

function sharedTail(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

export function matchTicket(ticket: Pick<TicketNumber, 'digits'>, draw: WinningNumbers): TicketMatch {
  const { digits } = ticket;
  const full = digits.length === 8;
  if (full && digits === draw.special) return { status: 'won', prize: 'special', matched: draw.special };
  if (full && digits === draw.grand) return { status: 'won', prize: 'grand', matched: draw.grand };
  let best: { prize: PrizeId; matched: string; tail: number } | null = null;
  for (const winning of draw.first) {
    const tail = sharedTail(digits, winning);
    const hit = TAIL_PRIZES.find(([need]) => tail >= need);
    if (hit && (!best || hit[0] > best.tail)) best = { prize: hit[1], matched: winning, tail: hit[0] };
  }
  if (!best) {
    const extra = draw.extraSixth.find((n) => digits.endsWith(n));
    if (extra) best = { prize: 'extraSixth', matched: extra, tail: 3 };
  }
  if (full) return best ? { status: 'won', prize: best.prize, matched: best.matched } : { status: 'none' };
  const checkFull = (['special', 'grand'] as const).filter((p) => draw[p].endsWith(digits));
  if (best) {
    const atLeast = (best.prize !== 'extraSixth' && best.tail === digits.length) || checkFull.length > 0;
    return { status: 'won', prize: best.prize, matched: best.matched, atLeast, ...(checkFull.length ? { checkFull } : {}) };
  }
  return checkFull.length ? { status: 'maybe', checkFull } : { status: 'none' };
}
