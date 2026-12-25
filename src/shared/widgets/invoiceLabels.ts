import { fillTemplate } from '../fillTemplate';
import { PRIZES, TAIL_PRIZES, type PrizeId } from '../invoiceMatch';
import { claimState, periodMonths, receiptHits, type CheckedReceipt, type InvoicePeriod, type ReceiptHit } from './invoice';

type Translate = (key: string) => string;

export interface InvoiceLabels {
  title: string;
  period: string;
  prizes: Record<PrizeId, string>;
  amount: string;
  amountWan: string;
  tailRule: string;
  tailDigits: string;
  claim: string;
  otherPrizes: string;
  cloud: string;
  source: string;
  result: ReturnType<typeof buildResultLabels>;
}

function buildResultLabels(t: Translate) {
  return {
    won: t('widget.invoice.result.won'), atLeast: t('widget.invoice.result.atLeast'), also: t('widget.invoice.result.also'),
    maybe: t('widget.invoice.result.maybe'), none: t('widget.invoice.result.none'),
    claim: { before: t('widget.invoice.result.claimBefore'), open: t('widget.invoice.result.claimOpen'), over: t('widget.invoice.result.claimOver') },
    and: t('widget.invoice.result.and'),
  };
}

const PRIZE_IDS = Object.keys(PRIZES) as PrizeId[];

export function buildInvoiceLabels(t: Translate): InvoiceLabels {
  return {
    title: t('widget.invoice.title'), period: t('invoice.period'),
    prizes: Object.fromEntries(PRIZE_IDS.map((prize) => [prize, t(`invoice.prize.${prize}`)])) as Record<PrizeId, string>,
    amount: t('widget.invoice.amount'), amountWan: t('widget.invoice.amountWan'),
    tailRule: t('widget.invoice.tailRule'), tailDigits: t('widget.invoice.tailDigits'),
    claim: t('widget.invoice.claim'), otherPrizes: t('widget.invoice.otherPrizes'), cloud: t('widget.invoice.cloud'), source: t('widget.invoice.source'),
    result: buildResultLabels(t),
  };
}

const pad2 = (n: number): string => String(n).padStart(2, '0');
export const slashDate = (day: string): string => day.replaceAll('-', '/');

export function periodName(p: string, labels: InvoiceLabels): string {
  const { roc, year, from, to } = periodMonths(p);
  return fillTemplate(labels.period, { roc, year, from: pad2(from), to: pad2(to) });
}

export function prizeAmount(prize: PrizeId, labels: InvoiceLabels): string {
  const { amount } = PRIZES[prize];
  return fillTemplate(amount >= 10_000 ? labels.amountWan : labels.amount, { amount: amount.toLocaleString('en-US'), wan: (amount / 10_000).toLocaleString('en-US') });
}

export interface PrizeRow {
  id: PrizeId;
  name: string;
  amount: string;
  numbers: readonly string[];
  tail: number;
}

export function prizeRows(period: InvoicePeriod, labels: InvoiceLabels): PrizeRow[] {
  const row = (id: PrizeId, numbers: readonly string[], tail: number): PrizeRow => ({ id, name: labels.prizes[id], amount: prizeAmount(id, labels), numbers, tail });
  return [
    row('special', [period.special], 8), row('grand', [period.grand], 8), row('first', period.first, 8),
    ...(period.extraSixth.length > 0 ? [row('extraSixth', period.extraSixth, 3)] : []),
    ...TAIL_PRIZES.filter(([n]) => n < 8).map(([n, id]) => row(id, [], n)),
  ];
}

export function tailRuleParts(tail: number, labels: InvoiceLabels): [string, string, string] {
  const [before, after = ''] = labels.tailRule.split('{{digits}}');
  return [before, fillTemplate(labels.tailDigits, { n: tail }), after];
}

export const claimText = (period: InvoicePeriod, labels: InvoiceLabels): string => fillTemplate(labels.claim, { from: slashDate(period.c[0]), until: slashDate(period.c[1]) });

export function invoiceNotes(period: InvoicePeriod, labels: InvoiceLabels): string[] {
  return [...(period.o ? [fillTemplate(labels.otherPrizes, { prizes: period.o.join(labels.result.and) })] : []), labels.cloud];
}

function hitText({ period, match }: ReceiptHit, today: string, labels: InvoiceLabels): string {
  const { result } = labels;
  const named = { period: periodName(period.p, labels), prizes: (match.checkFull ?? []).map((prize) => labels.prizes[prize]).join(result.and) };
  const claim = fillTemplate(result.claim[claimState(period, today)], { from: slashDate(period.c[0]), until: slashDate(period.c[1]) });
  if (match.status === 'maybe' || !match.prize) return `${fillTemplate(result.maybe, named)}${claim}`;
  const won = fillTemplate(match.atLeast ? result.atLeast : result.won, { ...named, prize: labels.prizes[match.prize], amount: prizeAmount(match.prize, labels) });
  return `${won}${claim}${match.checkFull ? fillTemplate(result.also, named) : ''}`;
}

export interface ReceiptVerdict { tone: 'won' | 'check' | 'over' | 'none'; lines: string[] }

export function receiptVerdict(receipt: CheckedReceipt, today: string, labels: InvoiceLabels): ReceiptVerdict {
  const hits = receiptHits(receipt);
  if (hits.length === 0) {
    return { tone: 'none', lines: [fillTemplate(labels.result.none, { periods: receipt.periods.map(({ p }) => periodName(p, labels)).join(labels.result.and) })] };
  }
  const alive = hits.filter(({ period }) => claimState(period, today) !== 'over');
  const tone = alive.some(({ match }) => match.status === 'won') ? 'won' : alive.length > 0 ? 'check' : 'over';
  return { tone, lines: hits.map((hit) => hitText(hit, today, labels)) };
}
