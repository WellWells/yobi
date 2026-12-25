import { addMonths, parseDay } from '../dateSpan';
import { matchTicket, type TicketMatch, type WinningNumbers } from '../invoiceMatch';
import { parseTicketNumbers } from '../invoiceNumbers';
import { isReadTime } from './readTime';

export interface InvoiceQuery { k: 'invoice' }

export interface InvoicePeriod extends WinningNumbers {
  p: string;
  d: string;
  c: [string, string];
  o?: string[];
}

export interface InvoiceWidget {
  k: 'invoice';
  v: 1;
  q: InvoiceQuery;
  r: number;
  i: number;
  w: InvoicePeriod[];
}

export interface InvoiceView { p: string }

export const INVOICE_PERIODS_MAX = 12;
export const INVOICE_OTHER_PRIZES_MAX = 10;
export const INVOICE_PRIZE_NAME_MAX = 40;
export const FIRST_PRIZES = 3;
const digits = (v: unknown, n: number): v is string => typeof v === 'string' && v.length === n && /^\d+$/.test(v);
const day = (v: unknown): v is string => typeof v === 'string' && parseDay(v, '2000-01-01') === v;
const list = <T>(v: unknown, max: number, ok: (one: unknown) => one is T): v is T[] => Array.isArray(v) && v.length <= max && v.every(ok);

function readPeriod(raw: unknown): InvoicePeriod | null {
  if (!raw || typeof raw !== 'object') return null;
  const { p, d, c, special, grand, first, extraSixth, o } = raw as Record<string, unknown>;
  if (!digits(p, 5) || !/(?:01|03|05|07|09|11)$/.test(p) || !day(d) || !list(c, 2, day) || c.length !== 2) return null;
  if (!digits(special, 8) || !digits(grand, 8)) return null;
  if (!list(first, 10, (one): one is string => digits(one, 8)) || first.length < FIRST_PRIZES || !list(extraSixth, 10, (one): one is string => digits(one, 3))) return null;
  if (o !== undefined && !list(o, INVOICE_OTHER_PRIZES_MAX, (one): one is string => typeof one === 'string' && one.length <= INVOICE_PRIZE_NAME_MAX)) return null;
  return { p, d, c: [c[0], c[1]], special, grand, first, extraSixth, ...(o && (o as string[]).length > 0 ? { o: o as string[] } : {}) };
}

export function readInvoiceQuery(raw: unknown): InvoiceQuery | null {
  return (raw as { k?: unknown } | null)?.k === 'invoice' ? { k: 'invoice' } : null;
}

export function readInvoice(raw: unknown): InvoiceWidget | null {
  if (!raw || typeof raw !== 'object') return null;
  const { k, v, q, r, i, w } = raw as Record<string, unknown>;
  const query = readInvoiceQuery(q);
  if (k !== 'invoice' || v !== 1 || !query || !isReadTime(r) || !Array.isArray(w) || w.length === 0 || w.length > INVOICE_PERIODS_MAX) return null;
  const periods = w.map(readPeriod);
  if (periods.includes(null) || !Number.isInteger(i) || (i as number) < 0 || (i as number) >= w.length) return null;
  const read = periods as InvoicePeriod[];
  if (read.some((one, at) => at > 0 && Number(one.p) >= Number(read[at - 1].p))) return null;
  return { k, v, q: query, r, i: i as number, w: read };
}

export const defaultInvoiceView = (widget: InvoiceWidget): InvoiceView => ({ p: widget.w[widget.i].p });

export function readInvoiceView(raw: unknown, widget: InvoiceWidget): InvoiceView {
  const p = (raw as { p?: unknown } | null)?.p;
  return widget.w.some((one) => one.p === p) ? { p: p as string } : defaultInvoiceView(widget);
}

export const invoicePeriodOf = (widget: InvoiceWidget, view: InvoiceView): InvoicePeriod => widget.w.find((one) => one.p === view.p) ?? widget.w[widget.i];

export function quotesWinningNumber(widget: InvoiceWidget, text: string): boolean {
  const plain = text.normalize('NFKC').replace(/[*_\s-]/g, '');
  return widget.w.some((one) => [one.special, one.grand, ...one.first].some((number) => plain.includes(number)));
}

export const invoiceSource = (p: string): string => `https://www.etax.nat.gov.tw/etw-main/ETW183W2_${p}/`;

export function periodMonths(p: string): { roc: number; year: number; from: number; to: number } {
  const roc = Number(p.slice(0, 3));
  const from = Number(p.slice(3));
  return { roc, year: roc + 1_911, from, to: from + 1 };
}

export function nextDrawDate(p: string): string {
  const { year, from } = periodMonths(p);
  return addMonths(`${year}-${String(from).padStart(2, '0')}-25`, 4);
}

export function nextPeriod(p: string): string {
  const { roc, from } = periodMonths(p);
  return from === 11 ? `${roc + 1}01` : `${p.slice(0, 3)}${String(from + 2).padStart(2, '0')}`;
}

export function claimState(period: Pick<InvoicePeriod, 'c'>, today: string): 'before' | 'open' | 'over' {
  return today < period.c[0] ? 'before' : today > period.c[1] ? 'over' : 'open';
}

export function periodsToCheck(widget: InvoiceWidget, view: InvoiceView, today: string): InvoicePeriod[] {
  return widget.w.filter((one) => one.p === view.p || claimState(one, today) !== 'over');
}

export interface CheckedReceipt { digits: string; periods: readonly InvoicePeriod[] }

export interface ReceiptHit { period: InvoicePeriod; match: TicketMatch }

export function receiptHits({ digits: number, periods }: CheckedReceipt): ReceiptHit[] {
  return periods
    .map((period) => ({ period, match: matchTicket({ digits: number }, period) }))
    .filter(({ match }) => match.status !== 'none');
}

const OTHER_DIGITS = /(?<!\d)\d{1,4}(?:[/.-]\d{1,4})+(?!\d)|(?:NT)?\$\s*\d+(?:[,.]\d+)*|(?<!\d)\d+(?:,\d{3})*\s*元|(?<!\d)\d{1,4}\s*(?:年|月|日(?!期))/gi;
const ONE_RECEIPT = /^\s*(?:[A-Z]{2})?[\s-]*(\d(?:[\s-]*\d){7})\s*$/i;
const WHOLE_DAY = /^\s*(?:(?:19|20)\d{2}[\s-]+[01]\d[\s-]+[0-3]\d|[0-3]\d[\s-]+[0-3]\d[\s-]+(?:19|20)\d{2})\s*$/;
const ENDS = /^\s*\d{3}(?:(?:[\s、;]|,(?!\d))+\d{3})*[\s、;,]*$/;
const LINE_SAID = 30;

function receiptsInLine(line: string): { receipts: string[]; bad: string[] } {
  const one = WHOLE_DAY.test(line) ? null : ONE_RECEIPT.exec(line);
  if (one) return { receipts: [one[1].replace(/\D/g, '')], bad: [] };
  if (ENDS.test(line)) return { receipts: line.match(/\d{3}/g) ?? [], bad: [] };
  const other: string[] = [];
  const { numbers, bad } = parseTicketNumbers(line.replace(OTHER_DIGITS, (found) => {
    other.push(found.trim());
    return ',';
  }));
  const receipts = numbers.filter(({ digits: run }) => run.length === 8).map(({ digits: run }) => run);
  const rest = [...numbers.filter(({ digits: run }) => run.length !== 8).map(({ display }) => display), ...bad, ...other];
  const said = line.trim();
  return { receipts, bad: receipts.length === 0 && rest.length > 0 && said.length <= LINE_SAID ? [said] : rest };
}

export function receiptsIn(raw: string): { receipts: string[]; bad: string[] } {
  const lines = raw.replaceAll('，', '、').normalize('NFKC').split(/[\r\n]+/).map(receiptsInLine);
  return { receipts: [...new Set(lines.flatMap(({ receipts }) => receipts))], bad: lines.flatMap(({ bad }) => bad) };
}
