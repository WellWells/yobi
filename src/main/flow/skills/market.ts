import { sendLog } from '../../helpers';
import { clampIntField, parseNumberField } from './numberField';
import { dailyRate, liveRate, rateHistory, type ForexQuote } from './forexRate';
import { BROWSER_UA, envelope, fetchJson } from './skillFetch';
import { marketSession, quoteTimeOf } from './quoteTime';
import type { MarketSession } from './quoteTime';
import {
  badMarketDate, dateReached, fetchHistory, HISTORY_NOT_FOUND, historyDecimals, historySeriesCap, readHistoryRequest,
  summarizeHistory,
} from './marketHistory';
import type { HistoryData, HistoryRequest, HistorySummary } from './marketHistory';
import { buildStockChart, chartFrom } from './stockChart';
import { TAIWAN_MARKET_INDEX } from './taiwanPeriod';
import { previousPrices, type CorporateEvents } from './previousClose';
import { isTaiwanSecurity, otherTaiwanMarket, round, taiwanLotShares, withTaiwanMarket } from './taiwanTechnicals';
import { errorText } from '../../../shared/errorText';
import { splitSymbols } from '../../../shared/flowListTerms';
import type { TurnStockChart } from '../../../shared/stockChart';
import type { RateWidget } from '../../../shared/widgets/rate';

interface ForexResult {
  base: string; target: string; rate: number; amount: number; converted: number; asOf: string;
  previousClose: number | null; session: MarketSession;
}

function rateDecimals(rate: number, precision: number): number {
  return rate > 0 && rate < 1 ? Math.min(12, precision - Math.floor(Math.log10(rate)) - 1) : precision;
}

function forexFields(r: ForexResult, precision: number): { json: Record<string, unknown>; subVars: Record<string, string> } {
  const decimals = rateDecimals(r.rate, precision);
  const rate = Number(r.rate.toFixed(decimals));
  const converted = Number(r.converted.toFixed(precision));
  const hasPrev = r.previousClose !== null && r.previousClose > 0;
  const previousClose = hasPrev ? String(Number(r.previousClose!.toFixed(decimals))) : '';
  const changePct = hasPrev
    ? String(Number((((r.rate - r.previousClose!) / r.previousClose!) * 100).toFixed(4)))
    : '';
  return {
    json: {
      base: r.base, target: r.target, rate, amount: r.amount, converted, asOf: r.asOf, session: r.session,
      previousClose, changePct,
    },
    subVars: {
      rate: String(rate),
      converted: String(converted),
      amount: String(r.amount),
      base: r.base,
      target: r.target,
      asOf: r.asOf,
      session: r.session,
      previousClose,
      changePct,
      isFailed: '0',
    },
  };
}

function buildForexEnvelope(r: ForexResult, precision: number): string {
  const { json, subVars } = forexFields(r, precision);
  return envelope(JSON.stringify(json), subVars);
}

function historySubVars(h: HistorySummary): Record<string, string> {
  return {
    startClose: String(h.startClose),
    endClose: String(h.endClose),
    periodChangePct: h.changePct === null ? '' : String(h.changePct),
    dateClose: h.dateClose === null ? '' : String(h.dateClose),
  };
}

function nowSec(): number {
  return Math.floor(Date.now() / 1_000);
}

function assertDateReached(req: HistoryRequest, dateRaw: string, histories: Array<HistoryData | null>, at: number): void {
  if (!req.date) return;
  const answered = histories.filter((h): h is HistoryData => !!h);
  if (answered.length > 0 && answered.every((h) => !dateReached(req, h.meta, at))) throw badMarketDate(dateRaw);
}

function rateWidget(base: string, target: string, quote: ForexQuote, amountRaw: string): RateWidget | null {
  if (quote.at === null || ![base, target].every((code) => /^[A-Z]{3}$/.test(code))) return null;
  const amount = Number(amountRaw);
  if (amount < 0) return null;
  return {
    k: 'rate', v: 1, r: Date.now(),
    w: [{ b: base, q: target, x: Number(quote.rate.toPrecision(10)), t: quote.at, ...(quote.daily ? { s: 'daily' as const } : {}), ...(amountRaw !== '' && Number.isFinite(amount) ? { a: amount } : {}) }],
  };
}

export async function execForex(
  config: Record<string, string>, timeoutMs: number, onChart?: (chart: TurnStockChart) => void, onWidget?: (widget: RateWidget) => void,
): Promise<string> {
  const base = (config.base ?? 'USD').trim().toUpperCase();
  const target = (config.target ?? '').trim().toUpperCase();
  const amountRaw = (config.amount ?? '').trim();
  const precision = clampIntField(config.precision, 4, 0, 12);

  const fail = (message: string): string => {
    sendLog(`💱 [Flow] Forex: ${message}`);
    return envelope(message, {
      rate: '0', converted: '0', amount: amountRaw || '1', base, target,
      asOf: '', session: '', previousClose: '', changePct: '', isFailed: '1',
    });
  };

  if (!base || !target) return fail('forex: base and target are required');
  const amount = amountRaw === '' ? 1 : Number(amountRaw);
  if (!Number.isFinite(amount)) return fail(`forex: invalid amount "${amountRaw}"`);
  if (base === target) {
    return buildForexEnvelope(
      { base, target, rate: 1, amount, converted: amount, asOf: '', previousClose: null, session: '' },
      precision,
    );
  }

  const keep = (quote: ForexQuote): void => {
    const widget = rateWidget(base, target, quote, amountRaw);
    if (widget) onWidget?.(widget);
  };
  const historyReq = readHistoryRequest(config, new Date());
  if (historyReq) {
    const at = nowSec();
    const symbol = `${base}${target}=X`;
    const [live, history] = await Promise.all([
      liveRate(base, target, timeoutMs),
      rateHistory(base, target, historyReq, timeoutMs, at, onChart ? chartFrom(historyReq) : undefined),
    ]);
    if (history === HISTORY_NOT_FOUND) {
      const legs = base !== 'USD' && target !== 'USD'
        ? `; get USD/${base} and USD/${target} history and divide (${target} per 1 ${base} = USD/${target} divided by USD/${base})`
        : '; check the currency code';
      return fail(`forex: Yahoo Finance has no ${base}/${target} pair${legs}`);
    }
    if (!live || !history) {
      return fail(`forex: history unavailable for ${base}/${target} — Yahoo Finance did not answer, and the daily fallback table has no history`);
    }
    assertDateReached(historyReq, (config.date ?? '').trim(), [history], at);
    const summary = summarizeHistory(history, historyReq, {
      decimals: historyDecimals(history.bars, precision), seriesCap: historySeriesCap(1), nowSec: at,
      quote: `${target} per 1 ${base}`, amount: amountRaw === '' ? undefined : amount, amountDecimals: precision,
    });
    if (!summary) return fail(`forex: no trading data from ${historyReq.from} to ${historyReq.to}`);
    const chart = history.whole ? buildStockChart(history.whole, null, historyReq, { symbol, name: '', decimals: historyDecimals(history.bars, precision), nowSec: at, start: summary.startDate }) : null;
    if (chart) onChart?.(chart);
    if (!historyReq.date) keep(live);
    const { json, subVars } = forexFields(
      { base, target, rate: live.rate, amount, converted: amount * live.rate, asOf: live.asOf, previousClose: live.previousClose, session: live.session },
      precision,
    );
    sendLog(`💱 [Flow] Forex: ${base}/${target} history ${historyReq.from}..${historyReq.to} (${String(summary.json.points)} days)`);
    return envelope(JSON.stringify({ ...json, history: summary.json }), { ...subVars, ...historySubVars(summary) });
  }

  const live = await liveRate(base, target, timeoutMs);
  if (!live) sendLog(`💱 [Flow] Forex: live quote unavailable for ${base}/${target}, falling back to the daily rate table`);
  try {
    const quote = live ?? await dailyRate(base, target, timeoutMs);
    sendLog(`💱 [Flow] Forex: 1 ${base} = ${quote.rate} ${target} (${quote.daily ? 'daily' : 'live'})`);
    keep(quote);
    return buildForexEnvelope(
      { base, target, rate: quote.rate, amount, converted: amount * quote.rate, asOf: quote.asOf, previousClose: quote.previousClose, session: quote.session },
      precision,
    );
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}

interface Quote {
  symbol: string; name: string; currency: string;
  chineseName?: string | null;
  price: number; previousClose: number | null; reference?: number;
  open: number | null; high: number | null; low: number | null; volume: number | null;
  marketTime: string;
  session: MarketSession;
}

export function computeChange(price: number, previousClose: number | null): { change: number | null; changePct: string } {
  if (previousClose === null) return { change: null, changePct: '' };
  const change = price - previousClose;
  const changePct = previousClose ? String(Number((change / previousClose * 100).toFixed(4))) : '';
  return { change: Number(change.toFixed(6)), changePct };
}

function lastNum(arr: unknown): number | null {
  if (!Array.isArray(arr)) return null;
  for (let i = arr.length - 1; i >= 0; i--) {
    const v = arr[i];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}

async function fetchQuote(symbol: string, timeoutMs: number): Promise<Quote | null> {
  const named = isTaiwanSecurity(symbol) ? chineseNameOf(symbol) : undefined;
  const quote = await fetchQuoteOf(symbol, timeoutMs);
  const other = quote === HISTORY_NOT_FOUND ? otherTaiwanMarket(symbol) : null;
  const found = other ? await fetchQuoteOf(other, timeoutMs) : quote;
  if (found === HISTORY_NOT_FOUND || !found) return null;
  return named ? { ...found, chineseName: await named } : found;
}

const NAME_WAIT_MS = 3_000;

async function chineseNameOf(symbol: string): Promise<string | null> {
  try {
    return await within(import('../../twStock/shareName').then(({ officialShareName }) => officialShareName(symbol)), NAME_WAIT_MS);
  } catch (err: unknown) {
    sendLog(`📈 [Flow] Stock: no official name for ${symbol}: ${errorText(err)}`);
    return null;
  }
}

async function fetchQuoteOf(symbol: string, timeoutMs: number): Promise<Quote | typeof HISTORY_NOT_FOUND | null> {
  if (!symbol) return null;
  let notFound = false;
  for (const host of ['query1', 'query2']) {
    try {
      const url = `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d${isTaiwanSecurity(symbol) ? '&events=div,split' : ''}`;
      const data = await fetchJson(url, timeoutMs, { 'User-Agent': BROWSER_UA }) as {
        chart?: { error?: unknown; result?: Array<{ meta?: Record<string, unknown>; events?: CorporateEvents; indicators?: { quote?: Array<Record<string, unknown>> } }> };
      };
      const result = data.chart?.result?.[0];
      if (data.chart?.error || !result?.meta) return null;
      const meta = result.meta;
      const q = result.indicators?.quote?.[0] ?? {};
      const price = parseNumberField(meta.regularMarketPrice);
      if (price === null) return null;
      return {
        symbol: String(meta.symbol ?? symbol),
        name: String(meta.longName ?? meta.shortName ?? symbol),
        currency: String(meta.currency ?? ''),
        price,
        ...previousPrices(meta, isTaiwanSecurity(symbol) ? result.events : undefined),
        open: lastNum(q.open),
        high: Number(meta.regularMarketDayHigh) || lastNum(q.high),
        low: Number(meta.regularMarketDayLow) || lastNum(q.low),
        volume: Number(meta.regularMarketVolume) || lastNum(q.volume),
        marketTime: quoteTimeOf(meta),
        session: marketSession(meta),
      };
    } catch (err) {
      if (err instanceof Error && err.message === 'HTTP 404') notFound = true;
    }
  }
  return notFound ? HISTORY_NOT_FOUND : null;
}

const EX_DAY = 'the share went ex-dividend or ex-rights on this day. change and changePct are against referencePrice (參考價: that close less what was given out), as the exchange counts them, not against the day before. ';
const EX_DAY_CLOSE_UNKNOWN = 'What it closed at the day before is not known: never call referencePrice that, or change the move from the day before';

function exDayNote(q: Quote): string {
  if (q.previousClose === null) return `${EX_DAY}${EX_DAY_CLOSE_UNKNOWN}`;
  const { change, changePct } = computeChange(q.price, q.previousClose);
  return `${EX_DAY}Against the ${q.previousClose} it closed at the day before: ${change} (${Number(changePct).toFixed(2)}%), what was given out not added back (未含息)`;
}

const NAME_UNKNOWN = 'not known: write the code';

function stockJson(q: Quote, tight = false): Record<string, unknown> {
  const { change, changePct } = computeChange(q.price, q.reference ?? q.previousClose);
  const lots = q.volume !== null && isTaiwanSecurity(q.symbol) ? { volumeLots: round(q.volume / taiwanLotShares(q.symbol), 1) } : {};
  const names = tight ? { name: q.chineseName ?? q.name } : { name: q.name, ...(q.chineseName === undefined ? {} : { chineseName: q.chineseName ?? NAME_UNKNOWN }) };
  return {
    symbol: q.symbol, ...names, currency: q.currency,
    price: q.price, open: q.open, high: q.high, low: q.low, volume: q.volume, ...lots,
    previousClose: q.previousClose, ...(q.reference === undefined ? {} : { referencePrice: q.reference, exDay: exDayNote(q) }),
    change, changePct, marketTime: q.marketTime, session: q.session,
  };
}

function stockSubVars(q: Quote): Record<string, string> {
  const { change, changePct } = computeChange(q.price, q.reference ?? q.previousClose);
  return {
    symbol: q.symbol, name: q.name, currency: q.currency,
    price: String(q.price),
    open: q.open == null ? '' : String(q.open),
    high: q.high == null ? '' : String(q.high),
    low: q.low == null ? '' : String(q.low),
    volume: q.volume == null ? '' : String(q.volume),
    previousClose: q.previousClose === null ? '' : String(q.previousClose),
    change: change === null ? '' : String(change),
    changePct,
    marketTime: q.marketTime,
    session: q.session,
    isFailed: '0',
  };
}

function buildStockEnvelope(q: Quote): string {
  return envelope(JSON.stringify(stockJson(q)), stockSubVars(q));
}

function priceDecimals(meta: Record<string, unknown>): number {
  return Math.min(6, Math.max(0, Math.round(parseNumberField(meta.priceHint) ?? 4)));
}

export const MULTI_HISTORY_OUTPUT_MAX = 3_300;

const SHARED_HISTORY_KEYS = ['source', 'from', 'to', 'timezone', 'values'] as const;

const LEFT_OUT_LAST = new Set(['points', 'change', 'high', 'low', 'volume']);

const INDEX_LINE_WAIT_MS = 2_000;
const WRITE_OUT_MS = 1_000;
async function within<T>(read: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), Math.max(0, ms)); });
  try {
    return await Promise.race([read, late]);
  } finally {
    clearTimeout(timer);
  }
}

function leadShare(symbols: readonly string[]): string | null {
  const shares = symbols.filter((symbol) => symbol.toUpperCase() !== TAIWAN_MARKET_INDEX);
  return shares.length === 1 && isTaiwanSecurity(shares[0]) ? shares[0] : null;
}

function withCloseBefore(q: Quote, h: HistoryData): Quote {
  const day = q.marketTime.slice(0, 10);
  if (q.reference === undefined || q.previousClose !== null || !h.bars.some(({ date }) => date === day)) return q;
  const before = h.bars.filter(({ date }) => date < day).at(-1);
  const known = before && !h.unclosed?.some(({ date }) => date > before.date && date < day);
  return known ? { ...q, previousClose: Number(before.close.toFixed(priceDecimals(h.meta))) } : q;
}

const CLOSE_BEFORE_WAIT_MS = 4_000;

async function fetchLoneQuote(symbol: string, timeoutMs: number): Promise<Quote | null> {
  const q = await fetchQuote(symbol, timeoutMs);
  if (!q || q.reference === undefined || q.previousClose !== null) return q;
  const day = q.marketTime.slice(0, 10);
  const h = await fetchHistory(q.symbol, { from: day, to: day, openEnd: false, fetchFrom: day, fetchTo: day }, Math.min(timeoutMs, CLOSE_BEFORE_WAIT_MS), nowSec());
  return h && h !== HISTORY_NOT_FOUND ? withCloseBefore(q, h) : q;
}

async function execStockHistory(symbols: string[], req: HistoryRequest, dateRaw: string, timeoutMs: number, onChart?: (chart: TurnStockChart) => void): Promise<string> {
  const at = nowSec();
  const deadline = Date.now() + timeoutMs - WRITE_OUT_MS;
  const lead = leadShare(symbols);
  const wideFrom = onChart ? chartFrom(req) : undefined;
  const marketIndex = lead || (onChart && symbols.some(isTaiwanSecurity)) ? fetchHistory(TAIWAN_MARKET_INDEX, req, timeoutMs, at, wideFrom) : null;
  const fetched = await Promise.all(symbols.map(async (s) => {
    const [q, own] = await Promise.all([
      fetchQuote(s, timeoutMs),
      marketIndex && s.toUpperCase() === TAIWAN_MARKET_INDEX ? marketIndex : fetchHistory(s, req, timeoutMs, at, wideFrom),
    ]);
    const moved = q !== null && q.symbol === otherTaiwanMarket(s);
    const read = moved ? await fetchHistory(q.symbol, req, timeoutMs, at, wideFrom) : own;
    const h = read === HISTORY_NOT_FOUND ? null : read;
    return { s, q: q && h ? withCloseBefore(q, h) : q, h };
  }));
  assertDateReached(req, dateRaw, fetched.map((f) => f.h), at);
  const left = deadline - Date.now();
  const read = marketIndex && await within(marketIndex, lead ? left : Math.min(left, INDEX_LINE_WAIT_MS));
  const index = read && read !== HISTORY_NOT_FOUND ? read.bars : null;
  const wideIndex = read && read !== HISTORY_NOT_FOUND ? read.whole?.bars ?? null : null;
  const draw = (q: Quote, h: HistoryData, summary: HistorySummary): void => {
    const chart = h.whole ? buildStockChart(h.whole, isTaiwanSecurity(q.symbol) ? wideIndex : null, req, { symbol: q.symbol, name: q.name, decimals: priceDecimals(h.whole.meta), nowSec: at, start: summary.startDate }) : null;
    if (chart) onChart?.(chart);
  };
  const leadItem = symbols.length > 1 ? fetched.find(({ s }) => s === lead) : undefined;
  const leadDays = leadItem?.h ? summarizeHistory(leadItem.h, req, { decimals: 2, seriesCap: 0, nowSec: at }) : null;
  const overLeadDays = (s: string, h: HistoryData): HistoryData => {
    if (!leadDays || s.toUpperCase() !== TAIWAN_MARKET_INDEX) return h;
    const upToLead = (data: HistoryData, from: string): HistoryData => {
      const bars = data.bars.filter(({ date }) => date >= from && date <= leadDays.endDate);
      const unclosed = data.unclosed?.filter(({ date }) => date >= from && date <= leadDays.endDate);
      return { ...data, bars, intradayLast: data.intradayLast && bars.at(-1) === data.bars.at(-1), ...(unclosed ? { unclosed } : {}) };
    };
    const cut = upToLead(h, leadDays.startDate);
    return cut.bars.length === 0 ? h : { ...cut, ...(h.whole ? { whole: upToLead(h.whole, '') } : {}) };
  };
  type Detail = 'whole' | 'brief' | 'none' | 'least';
  const build = (cap: number, detail: Detail): Array<{ s: string; q: Quote | null; summary: HistorySummary | null }> => fetched.map(({ s, q, h }) => {
    const taiwan = !q || detail === 'none' || detail === 'least' || !isTaiwanSecurity(q.symbol) ? undefined : detail === 'whole' ? { lotShares: taiwanLotShares(q.symbol), index } : 'brief';
    return { s, q, summary: q && h ? summarizeHistory(overLeadDays(s, h), req, { decimals: priceDecimals(h.meta), seriesCap: cap, nowSec: at, taiwan, dated: h }) : null };
  });

  if (symbols.length === 1) {
    const [{ s, q, summary }] = build(historySeriesCap(1), 'whole');
    if (!q || !summary) {
      const why = q && fetched[0].h ? `no trading data from ${req.from} to ${req.to}` : 'history unavailable';
      sendLog(`📈 [Flow] Stock: ${why} for ${s}`);
      return envelope(`(${why}: ${s})`, { symbol: s, isFailed: '1' });
    }
    sendLog(`📈 [Flow] Stock: ${q.symbol} history ${req.from}..${req.to} (${String(summary.json.points)} days)`);
    if (fetched[0].h) draw(q, fetched[0].h, summary);
    return envelope(JSON.stringify({ ...stockJson(q), history: summary.json }), { ...stockSubVars(q), ...historySubVars(summary) });
  }

  type Item = { symbol: string; summary: HistorySummary };
  const span = ({ summary }: Item): string => `${summary.startDate} to ${summary.endDate}`;
  const usualOf = (items: readonly Item[]): Item | null => {
    const having = (item: Item): number => items.filter((other) => span(other) === span(item)).length;
    return items.reduce<Item | null>((best, item) => (best && having(best) >= having(item) ? best : item), null);
  };
  const otherDays = (own: Item, usual: Item | null): Record<string, string> => {
    const ofLead = leadItem?.q && leadDays ? { symbol: leadItem.q.symbol, summary: leadDays } : null;
    if (own.symbol === TAIWAN_MARKET_INDEX && ofLead && span(own) === span(ofLead)) return { days: `${span(own)}: the days ${ofLead.symbol} has, to compare the two` };
    return usual && span(own) !== span(usual) ? { days: `${span(own)}, where ${usual.symbol} has ${span(usual)}: not the same days, so say so when comparing the changes` } : {};
  };
  const render = (cap: number, detail: Detail): string => {
    let shared: Record<string, unknown> | null = null;
    const built = build(cap, detail);
    const usual = usualOf(built.flatMap(({ q, summary }) => (q && summary ? [{ symbol: q.symbol, summary }] : [])));
    return JSON.stringify(built.map(({ s, q, summary }) => {
      if (!q || !summary) return { symbol: s, isFailed: 1 };
      const history = { ...summary.json };
      if (shared) {
        for (const key of SHARED_HISTORY_KEYS) if (history[key] === shared[key]) delete history[key];
      } else {
        shared = history;
      }
      const days = otherDays({ symbol: q.symbol, summary }, usual);
      const told = detail === 'least' ? Object.fromEntries(Object.entries(history).filter(([key]) => !LEFT_OUT_LAST.has(key))) : history;
      return { ...stockJson(q, detail === 'none' || detail === 'least'), history: { ...days, ...told } };
    }));
  };
  let cap = historySeriesCap(symbols.length);
  let detail: Detail = lead ? 'whole' : 'brief';
  let output = render(cap, detail);
  while (output.length > MULTI_HISTORY_OUTPUT_MAX && detail !== 'least') {
    if (cap > 0) cap = cap > 3 ? Math.floor(cap / 2) : 0;
    else detail = detail === 'whole' ? 'brief' : detail === 'brief' ? 'none' : 'least';
    output = render(cap, detail);
  }
  build(0, 'none').forEach(({ s, q, summary }, i) => {
    const { h } = fetched[i];
    if (q && h && summary) draw(q, overLeadDays(s, h), summary);
  });
  sendLog(`📈 [Flow] Stock: ${symbols.length} symbols with history ${req.from}..${req.to} (series ${cap})`);
  return output;
}

export async function execStock(config: Record<string, string>, timeoutMs: number, onChart?: (chart: TurnStockChart) => void): Promise<string> {
  const symbols = splitSymbols(config.symbol).map(withTaiwanMarket);

  if (symbols.length === 0) {
    sendLog('📈 [Flow] Stock: no symbol');
    return envelope('(no symbol)', { isFailed: '1' });
  }

  const historyReq = readHistoryRequest(config, new Date());
  if (historyReq) return execStockHistory(symbols, historyReq, (config.date ?? '').trim(), timeoutMs, onChart);

  if (symbols.length === 1) {
    const q = await fetchLoneQuote(symbols[0], timeoutMs);
    if (!q) {
      sendLog(`📈 [Flow] Stock: quote unavailable for ${symbols[0]}`);
      return envelope(`(quote unavailable: ${symbols[0]})`, { symbol: symbols[0], isFailed: '1' });
    }
    sendLog(`📈 [Flow] Stock: ${q.symbol} ${q.price} ${q.currency}`);
    return buildStockEnvelope(q);
  }

  const quotes = await Promise.all(symbols.map((s) => fetchLoneQuote(s, timeoutMs).then((q) => ({ s, q }))));
  sendLog(`📈 [Flow] Stock: ${quotes.filter((x) => x.q).length}/${symbols.length} quotes`);
  return JSON.stringify(quotes.map(({ s, q }) => (q ? stockJson(q) : { symbol: s, isFailed: 1 })));
}
