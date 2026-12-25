import { addDays, daysBetween, taipeiClock, type TaipeiClock } from '../rail/railTime';
import { failUnread, readAll, sourceNote, type Dataset, type DatasetStore, type Reading, type SourceNote, type UnreadSource } from '../twData/datasetStore';
import { taiwanLotShares } from '../flow/skills/taiwanTechnicals';
import type { NewsStore } from './newsStore';
import { industriesOf, STOCK_DATASETS, type Industry } from './stockDatasets';
import { findSecurities, type Lookup, type Security } from './stockLookup';
import { amountText, growthPct, lots, round2, sharePct } from './stockMath';
import type {
  DisposalRow, DividendDecisionRow, ExDividendRow, HolderRow, InstitutionRow, MarginRow, Market, NewsFile, QuoteRow, RevenueRow, StatementField, StatementRow, ValuationRow,
} from './stockTypes';

const MARKETS = ['twse', 'tpex'] as const;
const MARKET_NAMES: Readonly<Record<Market, string>> = { twse: '上市', tpex: '上櫃' };
const NEWS_BODY_MAX = 1_500;
const SNAPSHOT_NEWS_MAX = 3;
const SNAPSHOT_NEWS_DAYS = 14;

export const SNAPSHOT_FIELDS = ['price', 'chips', 'valuation', 'revenue', 'dividends', 'disposal', 'news'] as const;
export type SnapshotField = (typeof SNAPSHOT_FIELDS)[number];
export const REVENUE_SORTS = ['yoy', 'mom', 'ytd', 'revenue'] as const;
export type RevenueSort = (typeof REVENUE_SORTS)[number];

type Answer = Record<string, unknown>;
type Table<R> = { day: string | null; rows: R[] };

export interface RevenueFilter {
  stocks?: readonly string[]; market?: Market; industry?: string;
  minYoy?: number; maxYoy?: number; minMom?: number; minYtd?: number; minRevenueThousand?: number;
  sort: RevenueSort; ascending: boolean; limit: number;
}
export interface NewsFilter { stocks?: readonly string[]; words?: readonly string[]; days: number; fullText: boolean; limit: number }
export interface DividendFilter { stocks?: readonly string[]; from?: string; to?: string; limit: number }

class Files {
  private constructor(private readonly readings: Map<string, Reading<unknown>>, readonly unread: UnreadSource[]) {}

  static async read(store: DatasetStore, datasets: readonly Dataset<unknown>[]): Promise<Files> {
    const { readings, unread } = await readAll(store, datasets);
    return new Files(readings, unread);
  }

  get nothing(): boolean {
    return this.readings.size === 0 && this.unread.length > 0;
  }

  rows<R>(dataset: Dataset<Table<R>>): R[] | null {
    return (this.readings.get(dataset.id)?.value as Table<R> | undefined)?.rows ?? null;
  }

  value<T>(dataset: Dataset<T>): T | null {
    return (this.readings.get(dataset.id)?.value as T | undefined) ?? null;
  }

  sources(): SourceNote[] {
    return [...this.readings.values()].map(sourceNote);
  }
}

function notFound(lookup: Lookup): Answer {
  return lookup.unresolved.length > 0 ? { unresolved: lookup.unresolved } : {};
}

function rankScope(filter: RevenueFilter, read: readonly Market[], companies: number): Answer {
  const percent = (value: number | undefined): string => (value === undefined ? 'not applied' : `${value}%`);
  return {
    companies: `${companies} in ${read.map((market) => MARKET_NAMES[market]).join(' and ')} that filed this month`,
    conditions: {
      min_revenue_ntd_million: filter.minRevenueThousand === undefined ? 'not applied: tiny companies included' : filter.minRevenueThousand / 1_000,
      min_yoy: percent(filter.minYoy), max_yoy: percent(filter.maxYoy), min_mom: percent(filter.minMom), min_ytd: percent(filter.minYtd),
      industry: filter.industry ?? 'not applied',
    },
  };
}

const NOT_CHECKED = 'not checked: see unread';

function unreadPart(...lists: UnreadSource[][]): Answer {
  const all = new Map(lists.flat().map((source) => [source.name, source]));
  return all.size > 0 ? { unread: [...all.values()] } : {};
}

const label = (security: { code: string; name: string; market: Market }): Answer => ({ code: security.code, name: security.name, market: MARKET_NAMES[security.market] });

export function revenueView(row: RevenueRow): Answer & { yoy_pct: number | null; mom_pct: number | null; ytd_yoy_pct: number | null } {
  return {
    month: row.month,
    revenue: amountText(row.current),
    revenue_ntd: dollars(row.current),
    yoy_pct: growthPct(row.current, row.sameMonthLastYear),
    mom_pct: growthPct(row.current, row.previousMonth),
    ytd_revenue: amountText(row.yearToDate),
    ytd_revenue_ntd: dollars(row.yearToDate),
    ytd_yoy_pct: growthPct(row.yearToDate, row.yearToDateLastYear),
    ...(row.note ? { company_note: row.note, company_note_explains: explainedBy(row) } : {}),
  };
}

const dollars = (thousand: number | null): number | null => (thousand === null ? null : thousand * 1_000);

const EXPLAIN_FROM_PCT = 50;

function explainedBy(row: RevenueRow): string {
  const known = growthPct(row.current, row.sameMonthLastYear) !== null && growthPct(row.yearToDate, row.yearToDateLastYear) !== null;
  const large = (now: number | null, before: number | null): boolean => known && Math.abs(growthPct(now, before) ?? 0) >= EXPLAIN_FROM_PCT;
  const month = large(row.current, row.sameMonthLastYear);
  const year = large(row.yearToDate, row.yearToDateLastYear);
  if (month && !year) return 'this month against the same month a year earlier';
  if (year && !month) return 'the year so far (January to this month) against a year earlier, not this month';
  return 'the change from a year earlier; the file does not say which: this month or the year so far';
}

function quoteView(row: QuoteRow): Answer {
  const previous = row.close !== null && row.change !== null ? row.close - row.change : null;
  return {
    trading_day: row.day, close_ntd: row.close, change_ntd: row.change, change_pct: growthPct(row.close, previous),
    open_ntd: row.open, high_ntd: row.high, low_ntd: row.low, volume_lots: lots(row.volume, taiwanLotShares(row.code)),
    ...(taiwanLotShares(row.code) === 1_000 ? {} : { currency: 'not NT dollars: the currency this ETF trades in' }),
  };
}

const difference = (now: number | null, before: number | null): number | null => (now === null || before === null ? null : now - before);

const marginView = (row: MarginRow): Answer => ({
  day: row.day ?? 'not in the file: the last trading day it was made for',
  margin_balance_lots: row.margin, margin_change_lots: difference(row.margin, row.marginBefore),
  short_balance_lots: row.short, short_change_lots: difference(row.short, row.shortBefore),
  short_to_margin_pct: sharePct(row.short ?? undefined, row.margin ?? undefined),
});

const institutionView = (row: InstitutionRow): Answer => ({
  day: row.day, foreign_net_lots: lots(row.foreign), investment_trust_net_lots: lots(row.trust), dealers_net_lots: lots(row.dealers), total_net_lots: lots(row.total),
});

const holderView = (row: HolderRow): Answer => ({
  week_ending: row.day, holders: row.holders, over_400_lots_pct: row.over400Pct, over_1000_lots_pct: row.over1000Pct, over_1000_lots_holders: row.over1000Holders,
});

const NO_LISTED_INSTITUTIONS = 'not available: the exchange has no open file of 三大法人 for 上市 stocks. Tell the user so and link https://www.twse.com.tw/zh/trading/foreign/t86.html';
const CHIPS_NOTE = '1 lot = 1 張 = 1,000 shares. Changes are against the trading day before: one day, not a trend. large_holders is one week with nothing to compare: never call it rising, steady or falling. Who they are is not published: they may be founders, parent companies or custodian banks. A short balance of 0 does not mean nobody is short: borrowed shares (借券) are not in it.';

function newsDueThrough(market: Market, clock: TaipeiClock): string {
  return addDays(clock.date, market === 'twse' && clock.minutes >= 8 * 60 ? -1 : -2);
}

export function dayRanges(days: readonly string[]): string[] {
  const ranges: [string, string][] = [];
  for (const day of days) {
    const last = ranges.at(-1);
    if (last && addDays(last[1], 1) === day) last[1] = day;
    else ranges.push([day, day]);
  }
  return ranges.map(([first, last]) => (first === last ? first : `${first}..${last}`));
}

interface NewsDays { market: Market; checked: string[]; partial: string[]; unchecked: string[]; through: string }

function newsScope(parts: readonly NewsDays[]): Answer {
  const named = (days: (part: NewsDays) => string[]): string => parts.filter((part) => days(part).length > 0)
    .map((part) => `${MARKET_NAMES[part.market]} ${dayRanges(days(part)).join(', ')}`).join('; ');
  const partial = named((part) => part.partial);
  const unchecked = named((part) => part.unchecked);
  return {
    days_checked: named((part) => part.checked) || 'none',
    ...(partial ? { days_checked_in_part: partial } : {}),
    ...(unchecked ? { days_not_checked: unchecked } : {}),
    ...(partial || unchecked ? { say: 'State the days checked. For any other day, report what is listed but never say there was no announcement.' } : {}),
    published_through: Object.fromEntries(parts.map((part) => [MARKET_NAMES[part.market], part.through])),
  };
}

function givenOnExDay(row: ExDividendRow): string {
  const gives = [
    ...(row.kind.includes('息') ? ['cash (現金股利)'] : []),
    ...(row.stockRatio ? ['new shares for free (股票股利)'] : []),
    ...(row.buyPer1000 ? ['the right to buy new shares (現金增資認股): not a dividend, holders pay for them'] : []),
  ];
  return gives.join(' and ') || 'not said in the file: new shares for free, or the right to buy them';
}

const exDividendView = (row: ExDividendRow): Answer => ({
  ex_day: row.day, kind: row.kind, gives: givenOnExDay(row), cash_ntd_per_share: row.cashPerShare,
  ...(row.stockRatio ? { new_shares_per_1000: round2(row.stockRatio * 1_000) } : {}),
  ...(row.buyPer1000 ? { may_buy_per_1000_held: round2(row.buyPer1000), buying_price_ntd: row.buyPrice ?? 'not announced yet' } : {}),
});

const decisionView = (row: DividendDecisionRow): Answer => ({
  period: row.period, stage: row.stage, board_day: row.boardDay, cash_ntd_per_share: round6(row.cashPerShare), stock_ntd_per_share: round6(row.stockPerShare),
});

const round6 = (value: number | null): number | null => (value === null ? null : Math.round(value * 1_000_000) / 1_000_000);

const disposalView = (row: DisposalRow): Answer => ({ announced: row.announced, period: row.period, reason: row.reason, measures: row.measures.slice(0, 600) });

const announcedAt = (row: { day: string; time: string }): string => `${row.day} ${row.time.slice(0, 5)}`.trim();

export class StockService {
  constructor(private readonly store: DatasetStore, private readonly news: NewsStore) {}

  today(): string {
    return taipeiClock(new Date(this.store.now())).date;
  }

  async snapshot(stocks: readonly string[], fields: readonly SnapshotField[]): Promise<Answer> {
    const lookup = await findSecurities(this.store, stocks);
    const markets = MARKETS.filter((market) => lookup.found.some((security) => security.market === market));
    const pick = (market: Market): Dataset<unknown>[] => [
      ...(fields.includes('price') ? [STOCK_DATASETS.quotes[market]] : []),
      ...(fields.includes('chips') ? [STOCK_DATASETS.margins[market], STOCK_DATASETS.holders, ...(market === 'tpex' ? [STOCK_DATASETS.institutions] : [])] : []),
      ...(fields.includes('valuation') ? [STOCK_DATASETS.valuations[market]] : []),
      ...(fields.includes('revenue') ? [STOCK_DATASETS.revenues[market]] : []),
      ...(fields.includes('dividends') ? [STOCK_DATASETS.exDividends[market], ...(market === 'twse' ? [STOCK_DATASETS.dividendDecisions] : [])] : []),
      ...(fields.includes('disposal') ? [STOCK_DATASETS.disposals[market]] : []),
    ];
    const files = await Files.read(this.store, [...new Set(markets.flatMap(pick))]);
    const newsRead = fields.includes('news') && markets.length > 0 ? await this.collectNews(SNAPSHOT_NEWS_DAYS + 1, markets) : null;
    if (files.nothing && !newsRead) failUnread(files.unread);
    const view = (security: Security): Answer => {
      const one = <R extends { code: string }>(dataset: Dataset<Table<R>>): R | null | undefined => {
        const rows = files.rows(dataset);
        return rows ? rows.find((row) => row.code === security.code) ?? null : undefined;
      };
      const all = <R extends { code: string }>(dataset: Dataset<Table<R>>): R[] | undefined => files.rows(dataset)?.filter((row) => row.code === security.code);
      const { market, code } = security;
      const out: Answer = { ...label(security) };
      const put = <R>(key: string, value: R | null | undefined, show: (value: R) => unknown): void => {
        if (value !== undefined) out[key] = value === null ? null : show(value);
      };
      put('price', one(STOCK_DATASETS.quotes[market]), quoteView);
      if (fields.includes('chips')) {
        const part = <R>(value: R | null | undefined, show: (value: R) => unknown): unknown => (value === undefined ? NOT_CHECKED : value && show(value));
        out.chips = {
          margin: part(one(STOCK_DATASETS.margins[market]), marginView),
          institutions: market === 'twse' ? NO_LISTED_INSTITUTIONS : part(one(STOCK_DATASETS.institutions), institutionView),
          large_holders: part(one(STOCK_DATASETS.holders), holderView),
        };
      }
      put('valuation', one(STOCK_DATASETS.valuations[market]), (row: ValuationRow) => ({ day: row.day, pe: row.pe, pb: row.pb, dividend_yield_pct: row.yieldPct }));
      put('revenue', one(STOCK_DATASETS.revenues[market]), revenueView);
      put('upcoming_ex_dividend', all(STOCK_DATASETS.exDividends[market]), (rows) => rows.filter((row) => (row.day ?? '') >= this.today()).map(exDividendView));
      if (market === 'twse') put('dividend_decisions', all(STOCK_DATASETS.dividendDecisions), (rows) => rows.map(decisionView));
      put('disposal', all(STOCK_DATASETS.disposals[market]), (rows) => rows.map(disposalView));
      if (newsRead) {
        const { total, rows } = this.news.search({ codes: [code], from: addDays(this.today(), -SNAPSHOT_NEWS_DAYS), to: this.today(), limit: SNAPSHOT_NEWS_MAX });
        const scope = newsScope(newsRead.days.filter((part) => part.market === market));
        out.recent_announcements = { ...scope, total, latest: rows.map((row) => ({ announced: announcedAt(row), subject: row.subject })) };
      }
      return out;
    };
    return {
      ...(fields.includes('chips') && markets.length > 0 ? { chips_note: CHIPS_NOTE } : {}),
      stocks: lookup.found.map(view), ...notFound(lookup),
      sources: [...files.sources(), ...(newsRead?.files.sources() ?? [])], ...unreadPart(lookup.unread, files.unread, newsRead?.files.unread ?? []),
    };
  }

  async revenue(filter: RevenueFilter): Promise<Answer> {
    const lookup = filter.stocks ? await findSecurities(this.store, filter.stocks) : null;
    const codes = lookup ? new Set(lookup.found.map((security) => security.code)) : null;
    const markets = filter.market ? [filter.market] : MARKETS;
    const files = await Files.read(this.store, markets.map((market) => STOCK_DATASETS.revenues[market]));
    const rows = markets.flatMap((market) => files.rows(STOCK_DATASETS.revenues[market]) ?? []);
    const latest = rows.reduce((month, row) => ((row.month ?? '') > month ? row.month as string : month), '');
    if (files.nothing) failUnread(files.unread);
    const reported = rows.filter((row) => row.month === latest);
    const earlier = codes ? rows.filter((row) => codes.has(row.code) && row.month !== latest).map((row) => row.code) : [];
    const absent = files.unread.length > 0 ? [] : (lookup?.found ?? []).filter((one) => !rows.some((row) => row.code === one.code)).map((one) => `${one.code} ${one.name}`);
    const sortKey = { yoy: 'yoy_pct', mom: 'mom_pct', ytd: 'ytd_yoy_pct', revenue: 'revenue_ntd' }[filter.sort];
    const atLeast = (value: number | null, floor: number | undefined): boolean => floor === undefined || (value !== null && value >= floor);
    const hits = (codes ? rows.filter((row) => codes.has(row.code)) : reported)
      .filter((row) => !filter.industry || row.industry.includes(filter.industry))
      .map((row) => ({ ...label(row), industry: row.industry, ...revenueView(row) } as Answer & ReturnType<typeof revenueView>))
      .filter((row) => atLeast(row.yoy_pct, filter.minYoy) && atLeast(row.mom_pct, filter.minMom) && atLeast(row.ytd_yoy_pct, filter.minYtd)
        && atLeast(row.revenue_ntd as number | null, filter.minRevenueThousand === undefined ? undefined : filter.minRevenueThousand * 1_000)
        && (filter.maxYoy === undefined || (row.yoy_pct !== null && row.yoy_pct <= filter.maxYoy)));
    const rank = (row: Answer): number => (row[sortKey] as number | null) ?? (filter.ascending ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY);
    hits.sort((a, b) => Number(a.month !== latest) - Number(b.month !== latest) || (filter.ascending ? rank(a) - rank(b) : rank(b) - rank(a)) || String(a.code).localeCompare(String(b.code)));
    return {
      ...(codes ? {} : { ranked: rankScope(filter, markets.filter((market) => files.rows(STOCK_DATASETS.revenues[market])), reported.length) }),
      month: latest || null, companies_reported: reported.length, companies_in_files: rows.length,
      ...(earlier.length > 0 ? { not_filed_for_this_month: earlier } : {}),
      ...(absent.length > 0 ? { no_row_in_the_files: absent } : {}),
      ...(filter.industry && hits.length === 0 ? { industries: [...new Set(rows.map((row) => row.industry))].sort() } : {}),
      total: hits.length, shown: Math.min(hits.length, filter.limit), companies: hits.slice(0, filter.limit),
      ...(lookup ? notFound(lookup) : {}), sources: files.sources(), ...unreadPart(lookup?.unread ?? [], files.unread),
    };
  }

  async collectNews(days = SNAPSHOT_NEWS_DAYS + 1, markets: readonly Market[] = MARKETS): Promise<{ files: Files; days: NewsDays[] }> {
    const files = await Files.read(this.store, markets.map((market) => STOCK_DATASETS.news[market]));
    for (const market of markets) {
      const file = files.value<NewsFile>(STOCK_DATASETS.news[market]);
      if (file) this.news.add(market, file);
    }
    const clock = taipeiClock(new Date(this.store.now()));
    const from = addDays(clock.date, -(days - 1));
    const period = Array.from({ length: daysBetween(from, clock.date) + 1 }, (_, i) => addDays(from, i));
    return {
      files,
      days: markets.map((market) => {
        const checked = this.news.days(market, from, clock.date);
        const partial = this.news.partialDays(market, from, clock.date);
        const due = newsDueThrough(market, clock);
        const last = this.news.days(market, due, clock.date).at(-1) ?? due;
        return { market, checked, partial, unchecked: period.filter((day) => !checked.includes(day) && !partial.includes(day)), through: last };
      }),
    };
  }

  async announcements(filter: NewsFilter): Promise<Answer> {
    const lookup = filter.stocks ? await findSecurities(this.store, filter.stocks) : null;
    const named = new Set(lookup?.found.map((security) => security.market));
    const { files, days } = await this.collectNews(filter.days, named.size > 0 ? [...named] : MARKETS);
    if (files.nothing && days.every((part) => part.checked.length + part.partial.length === 0)) failUnread(files.unread);
    const today = this.today();
    const codes = lookup?.found.map((security) => security.code);
    const found = codes?.length === 0 ? { total: 0, rows: [] }
      : this.news.search({ ...(codes ? { codes } : {}), words: filter.words, from: addDays(today, -(filter.days - 1)), to: today, limit: filter.limit });
    return {
      ...newsScope(days),
      ...(codes ? {} : { covers: `the newest ${found.rows.length} of ${found.total} of ALL companies. For what one company announced, call again with stocks: a company missing here may well have announced something` }),
      total: found.total, shown: found.rows.length,
      announcements: found.rows.map((row) => ({
        ...label(row), announced: announcedAt(row), subject: row.subject, rule: row.clause, event_day: row.eventDay,
        ...(filter.fullText ? { text: row.body.slice(0, NEWS_BODY_MAX), ...(row.body.length > NEWS_BODY_MAX ? { text_truncated: true } : {}) } : {}),
        ...(row.revised ? { revised: true } : {}),
      })),
      ...(lookup ? notFound(lookup) : {}), sources: files.sources(), ...unreadPart(lookup?.unread ?? [], files.unread),
    };
  }

  async financials(stocks: readonly string[]): Promise<Answer> {
    const lookup = await findSecurities(this.store, stocks);
    const parts: { readings: Files[]; companies: Answer[] } = { readings: [], companies: [] };
    let anyRead = lookup.found.length === 0;
    for (const market of MARKETS) {
      const wanted = new Set(lookup.found.filter((security) => security.market === market).map((security) => security.code));
      const rows = new Map<string, StatementRow[]>();
      const tried = new Set<Industry>();
      for (;;) {
        const orders = lookup.found.filter((one) => wanted.has(one.code) && !rows.has(one.code)).map(industriesOf);
        const industry = [...orders.map(([likely]) => likely), ...(orders[0] ?? [])].find((one) => !tried.has(one));
        if (!industry) break;
        tried.add(industry);
        const files = STOCK_DATASETS.statements[market][industry];
        const read = await Files.read(this.store, files);
        anyRead ||= !read.nothing;
        let used = false;
        for (const dataset of files) {
          for (const row of read.rows(dataset) ?? []) {
            if (!wanted.has(row.code)) continue;
            rows.set(row.code, [...(rows.get(row.code) ?? []), row]);
            used = true;
          }
        }
        if (used || read.unread.length > 0) parts.readings.push(read);
      }
      const unread = parts.readings.some((read) => read.unread.length > 0);
      for (const security of lookup.found.filter((one) => one.market === market)) {
        const own = rows.get(security.code);
        parts.companies.push({ ...label(security), ...(own ? statementView(own) : { statement: unread ? NOT_CHECKED : null }) });
      }
    }
    if (!anyRead) failUnread(parts.readings.flatMap((read) => read.unread));
    return {
      companies: parts.companies, ...notFound(lookup), sources: parts.readings.flatMap((files) => files.sources()),
      ...unreadPart(lookup.unread, ...parts.readings.map((files) => files.unread)),
    };
  }

  async dividends(filter: DividendFilter): Promise<Answer> {
    const lookup = filter.stocks ? await findSecurities(this.store, filter.stocks) : null;
    const codes = lookup ? new Set(lookup.found.map((security) => security.code)) : null;
    const files = await Files.read(this.store, [...MARKETS.map((market) => STOCK_DATASETS.exDividends[market]), ...(codes ? [STOCK_DATASETS.dividendDecisions] : [])]);
    if (files.nothing) failUnread(files.unread);
    const from = filter.from ?? this.today();
    const hits = MARKETS.flatMap((market) => files.rows(STOCK_DATASETS.exDividends[market]) ?? [])
      .filter((row) => row.day !== null && row.day >= from && (!filter.to || row.day <= filter.to) && (!codes || codes.has(row.code)))
      .sort((a, b) => (a.day as string).localeCompare(b.day as string) || a.code.localeCompare(b.code));
    const decisions = codes ? files.rows(STOCK_DATASETS.dividendDecisions)?.filter((row) => codes.has(row.code)) : undefined;
    const listed = (rows: ExDividendRow[]): Answer => ({
      total: rows.length, shown: Math.min(rows.length, filter.limit),
      ...(rows.length > filter.limit ? { not_shown: `${rows.length - filter.limit} more, from ${rows[filter.limit].day} on: ask again with a higher limit or a later from` } : {}),
      rows: rows.slice(0, filter.limit).map((row) => ({ ...label(row), ...exDividendView(row) })),
    });
    const isFund = (row: ExDividendRow): boolean => row.code.startsWith('0');
    return {
      from, to: filter.to ?? 'all published',
      companies: listed(hits.filter((row) => !isFund(row))), funds: listed(hits.filter(isFund)),
      ...(decisions ? { listed_company_decisions: decisions.map((row) => ({ code: row.code, name: row.name, ...decisionView(row) })) } : {}),
      ...(lookup ? notFound(lookup) : {}), sources: files.sources(), ...unreadPart(lookup?.unread ?? [], files.unread),
    };
  }
}

const WITHHELD_NAMES: Partial<Record<StatementField, string>> = { pretaxIncome: 'pretax_income' };

const QUARTER_ENDS = ['03-31', '06-30', '09-30', '12-31'];
const QUARTER_MONTHS = ['March', 'June', 'September', 'December'];

function reportPeriod(year: number, quarter: number): Answer {
  const span = `${year}-01-01 to ${year}-${QUARTER_ENDS[quarter - 1]}`;
  if (quarter === 1) return { period: `${span}: the first quarter (第 1 季)` };
  return {
    period: `${span}: January to ${QUARTER_MONTHS[quarter - 1]} added up (第 1 至第 ${quarter} 季累計)`,
    one_quarter_alone: `not in this file: income, eps and margins are of all ${quarter} quarters together`,
  };
}

function statementView(rows: readonly StatementRow[]): Answer {
  const [latest] = [...rows].sort((a, b) => b.year - a.year || b.quarter - a.quarter);
  const current = rows.filter((row) => row.year === latest.year && row.quarter === latest.quarter);
  const values = Object.assign({}, ...current.map((row) => row.values)) as StatementRow['values'];
  const withheld = [...new Set(current.flatMap((row) => row.withheld))].map((field) => WITHHELD_NAMES[field] ?? field);
  const income = {
    revenue: values.revenue ?? null, gross_profit: values.grossProfit ?? null, operating_income: values.operatingIncome ?? null,
    pretax_income: values.pretaxIncome ?? null, net_income: values.netIncome ?? null, net_income_to_parent: values.netIncomeToParent ?? null,
  };
  const balance = { assets: values.assets ?? null, liabilities: values.liabilities ?? null, equity: values.equity ?? null };
  const inDollars = (amounts: Record<string, number | null>): Answer => Object.fromEntries(Object.entries(amounts).map(([key, value]) => [key, dollars(value)]));
  const inWords = (amounts: Record<string, number | null>): Answer => Object.fromEntries(Object.entries(amounts).map(([key, value]) => [key, amountText(value)]));
  return {
    ...reportPeriod(latest.year, latest.quarter),
    income: inWords(income),
    income_ntd: inDollars(income),
    eps_accumulated_ntd: values.eps ?? null,
    margins_pct: {
      gross: sharePct(values.grossProfit, values.revenue), operating: sharePct(values.operatingIncome, values.revenue), net: sharePct(values.netIncome, values.revenue),
    },
    balance: inWords(balance),
    balance_ntd: inDollars(balance),
    debt_ratio_pct: sharePct(values.liabilities, values.assets),
    book_value_per_share_ntd: values.bookValuePerShare ?? null,
    ...(withheld.length > 0 ? { withheld: { fields: withheld, reason: 'the official file contradicts itself on these figures; read them on MOPS' } } : {}),
  };
}
