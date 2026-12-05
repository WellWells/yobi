import { claimWindowOf, drawDateOf, periodCode, periodFromCode, ROC_OFFSET, taipeiDate } from './invoicePeriods';
import type { PeriodRef } from './invoicePeriods';
import { MAX_TICKET_NUMBERS, parseTicketNumbers, type TicketNumber } from '../../shared/invoiceNumbers';

export interface InvoiceDraw extends PeriodRef {
  period: string;
  label: string;
  drawnAt: string;
  claimFrom: string;
  claimUntil: string;
  special: string;
  grand: string;
  first: string[];
  extraSixth: string[];
  otherPrizes: string[];
  link: string;
}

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

const TAIL_PRIZES: readonly (readonly [number, PrizeId])[] = [
  [8, 'first'], [7, 'second'], [6, 'third'], [5, 'fourth'], [4, 'fifth'], [3, 'sixth'],
];

function tagText(block: string, tag: string): string {
  const m = new RegExp(`<${tag}>\\s*(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?\\s*</${tag}>`).exec(block);
  return m?.[1].trim() ?? '';
}

function prizeRows(description: string): [string, string[]][] {
  const rows: [string, string[]][] = [];
  for (const m of description.matchAll(/<p>\s*([^：:<]+?)\s*[：:]\s*([^<]*)<\/p>/g)) {
    rows.push([m[1].trim(), m[2].match(/\d+/g) ?? []]);
  }
  return rows;
}

const isFull = (n: string): boolean => /^\d{8}$/.test(n);

function itemPeriod(link: string, title: string): PeriodRef | null {
  const fromLink = /_(\d{5})\/?$/.exec(link);
  if (fromLink) return periodFromCode(fromLink[1]);
  const fromTitle = /(\d{2,3})\s*年\s*(\d{1,2})\s*[~～\-–]\s*\d{1,2}\s*月/.exec(title);
  return fromTitle ? periodFromCode(`${fromTitle[1]}${fromTitle[2].padStart(2, '0')}`) : null;
}

export function parseInvoiceFeed(xml: string): InvoiceDraw[] {
  const draws: InvoiceDraw[] = [];
  for (const item of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = item[1];
    const link = tagText(block, 'link');
    const ref = itemPeriod(link, tagText(block, 'title'));
    if (!ref) continue;
    let special = '';
    let grand = '';
    const first: string[] = [];
    const extraSixth: string[] = [];
    const otherPrizes: string[] = [];
    for (const [label, numbers] of prizeRows(tagText(block, 'description'))) {
      if (label === '特別獎') special = numbers.find(isFull) ?? '';
      else if (label === '特獎') grand = numbers.find(isFull) ?? '';
      else if (label === '頭獎') first.push(...numbers.filter(isFull));
      else if (label === '增開六獎') extraSixth.push(...numbers.filter((n) => /^\d{3}$/.test(n)));
      else otherPrizes.push(label);
    }
    if (!special || !grand || first.length === 0) continue;
    const published = Date.parse(tagText(block, 'pubDate'));
    const drawnAt = Number.isFinite(published) ? taipeiDate(new Date(published)) : drawDateOf(ref);
    const claim = claimWindowOf(drawnAt);
    const startMonth = String(ref.startMonth).padStart(2, '0');
    draws.push({
      ...ref,
      period: periodCode(ref),
      label: `${ref.year - ROC_OFFSET}年${startMonth}~${String(ref.startMonth + 1).padStart(2, '0')}月`,
      drawnAt,
      claimFrom: claim.from,
      claimUntil: claim.until,
      special,
      grand,
      first,
      extraSixth,
      otherPrizes,
      link,
    });
  }
  const seen = new Set<string>();
  return draws
    .sort((a, b) => Number(b.period) - Number(a.period))
    .filter((d) => !seen.has(d.period) && seen.add(d.period));
}

export { MAX_TICKET_NUMBERS, parseTicketNumbers, type TicketNumber };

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

export function matchTicket(ticket: TicketNumber, draw: InvoiceDraw): TicketMatch {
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
