import { isReadTime } from './readTime';

export type CurrencyPair = [base: string, quote: string];

export interface RateQuery { k: 'rate'; p: CurrencyPair[] }

export interface RateItem {
  b: string;
  q: string;
  x: number;
  t: number;
  s?: 'daily';
  a?: number;
}

export interface RateWidget {
  k: 'rate';
  v: 1;
  r: number;
  w: RateItem[];
}

export interface RateView {
  i: number;
  n: string;
  f: 0 | 1;
  o?: 1;
  m?: Readonly<Record<number, Omit<RateView, 'm'>>>;
}

export const RATES_MAX = 6;
const RATES_HELD = 24;
const AMOUNT_CHARS = 24;

const currency = (v: unknown): v is string => typeof v === 'string' && /^[A-Z]{3}$/.test(v);
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e15;

function readItem(raw: unknown): RateItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const { b, q, x, t, s, a } = raw as Record<string, unknown>;
  if (!currency(b) || !currency(q) || b === q || !positive(x) || !isReadTime(t) || (s !== undefined && s !== 'daily') || (a !== undefined && a !== 0 && !positive(a))) return null;
  return { b, q, x, t, ...(s ? { s: 'daily' as const } : {}), ...(a !== undefined ? { a } : {}) };
}

export function readRateQuery(raw: unknown): RateQuery | null {
  const { k, p } = (raw ?? {}) as { k?: unknown; p?: unknown };
  if (k !== 'rate' || !Array.isArray(p) || p.length === 0 || p.length > RATES_MAX) return null;
  const pairs = p.filter((one): one is CurrencyPair => Array.isArray(one) && one.length === 2 && one.every(currency) && one[0] !== one[1]);
  return pairs.length === p.length ? { k, p: pairs.map(([b, q]): CurrencyPair => [b, q]) } : null;
}

export function readRate(raw: unknown): RateWidget | null {
  if (!raw || typeof raw !== 'object') return null;
  const { k, v, r, w } = raw as Record<string, unknown>;
  if (k !== 'rate' || v !== 1 || !isReadTime(r) || !Array.isArray(w) || w.length === 0 || w.length > RATES_MAX) return null;
  const items = w.map(readItem);
  return items.includes(null) ? null : { k, v, r, w: items as RateItem[] };
}

const samePair = (one: RateItem, other: RateItem): boolean => one.b === other.b && one.q === other.q;

export function joinRates(held: RateWidget, read: RateWidget): RateWidget {
  const fresh = new Map(read.w.map((one) => [`${one.b}${one.q}`, one]));
  const w = held.w.map((one): RateItem => {
    const { a: _asked, ...quote } = fresh.get(`${one.b}${one.q}`) ?? one;
    return { ...quote, ...(one.a !== undefined ? { a: one.a } : {}) };
  });
  for (const one of read.w) {
    const same = w.filter((item) => samePair(item, one));
    if (one.a === undefined ? same.length > 0 : same.some((item) => item.a === one.a)) continue;
    const bare = w.findIndex((item) => samePair(item, one) && item.a === undefined);
    if (bare >= 0) w[bare] = one;
    else w.push(one);
  }
  return { ...held, r: read.r, w: w.slice(-RATES_HELD) };
}

export function refreshRates(held: RateWidget, read: RateWidget): { widget: RateWidget; kept: number } {
  const fresh = (item: RateItem): RateItem | undefined => read.w.find((one) => samePair(one, item));
  const w = held.w.map((item): RateItem => {
    const now = fresh(item);
    return now ? { ...now, ...(item.a !== undefined ? { a: item.a } : {}) } : item;
  });
  return { widget: { ...held, r: read.r, w }, kept: held.w.filter((item) => !fresh(item)).length };
}

export function rateQueryOf({ w }: RateWidget): RateQuery {
  return { k: 'rate', p: [...new Map(w.map(({ b, q }) => [`${b}${q}`, [b, q] as CurrencyPair])).values()] };
}

const EVERYDAY: Readonly<Record<string, number>> = {
  TWD: 100, JPY: 100, INR: 100, PHP: 100, HUF: 100, RUB: 100, KRW: 1_000, CLP: 1_000, COP: 1_000, VND: 10_000, IDR: 10_000,
};
const everyday = (code: string): number => EVERYDAY[code] ?? 10;

export function rateUnit(rate: number): number {
  return [1, 10, 100, 1_000, 10_000].find((unit) => unit * rate >= 0.5 && unit !== 10) ?? 100_000;
}

export const commonAmounts = (code: string): number[] => [1, 5, 10, 50, 100].map((step) => step * everyday(code));

export function viewOfItem(widget: RateWidget, i: number): RateView {
  const { a, x, b } = widget.w[i];
  const opens = a ?? (x >= 0.5 ? 1 : Math.max(rateUnit(x), everyday(b)));
  return { i, n: tidyAmount(opens), f: 0 };
}

export function rateGoTo(widget: RateWidget, { m, ...left }: RateView, i: number): RateView {
  return { ...(m?.[i] ?? viewOfItem(widget, i)), m: { ...m, [left.i]: left } };
}

export const defaultRateView = (widget: RateWidget): RateView => viewOfItem(widget, 0);

export function readRateView(raw: unknown, widget: RateWidget): RateView {
  const { i, n, f, o } = (raw ?? {}) as Record<string, unknown>;
  if (!Number.isInteger(i) || (i as number) < 0 || (i as number) >= widget.w.length || typeof n !== 'string' || n.length > AMOUNT_CHARS || (f !== 0 && f !== 1)) return defaultRateView(widget);
  return { i: i as number, n, f, ...(o === 1 ? { o } : {}) };
}

export function parseAmount(text: string): number | null {
  const plain = text.normalize('NFKC').trim().replaceAll('，', ',');
  if (!/^(?:\d{1,3}(?:,\d{3})+|\d{1,3}(?: \d{3})+|\d+)?(?:\.\d*)?$/.test(plain) || !/\d/.test(plain)) return null;
  const amount = Number(plain.replace(/[, ]/g, ''));
  return Number.isFinite(amount) && amount < 1e15 ? amount : null;
}

export const tidyAmount = (amount: number): string => amount.toLocaleString('en-US', { maximumFractionDigits: 20 });

function decimalsOf(code: string): number {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

export function moneyText(amount: number, code: string): string {
  const decimals = decimalsOf(code);
  if (amount > 0 && amount < (decimals === 0 ? 10 : 1)) return amount.toLocaleString('en-US', { maximumSignificantDigits: 4 });
  return amount.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export const rateText = (rate: number): string => rate.toLocaleString('en-US', { maximumSignificantDigits: 5 });

export function rateFields(widget: RateWidget, view: RateView): { code: string; side: 0 | 1; text: string }[] {
  const { b, q, x } = widget.w[view.i];
  const amount = parseAmount(view.n);
  const other = amount === null ? '' : view.f === 0 ? moneyText(amount * x, q) : moneyText(amount / x, b);
  const sides: { code: string; side: 0 | 1; text: string }[] = [
    { code: b, side: 0, text: view.f === 0 ? view.n : other }, { code: q, side: 1, text: view.f === 1 ? view.n : other },
  ];
  return view.o ? [sides[1], sides[0]] : sides;
}

export function directionOf(widget: RateWidget, view: Pick<RateView, 'i' | 'o'>): { from: string; to: string; rate: number; side: 0 | 1 } {
  const { b, q, x } = widget.w[view.i];
  return view.o ? { from: q, to: b, rate: 1 / x, side: 1 } : { from: b, to: q, rate: x, side: 0 };
}
