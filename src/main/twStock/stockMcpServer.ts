import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { createToolServer, type ToolServer } from '../mcp/inProcessServer';
import { addDays, isIsoDate } from '../rail/railTime';
import { alsoNamed, enumAliases } from '../rail/railToolAliases';
import { numberOrNull } from '../twData/twValues';
import { NEWS_KEEP_DAYS } from './newsStore';
import {
  REVENUE_SORTS, SNAPSHOT_FIELDS, type RevenueSort, type SnapshotField, type StockService,
} from './stockService';
import type { Market } from './stockTypes';

export const STOCK_SERVER_NAME = 'taiwan-stocks';
const MAX_STOCKS = 10;
const MAX_ROWS = 50;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;
const STOCKS_NAMES = alsoNamed('stock', 'symbol', 'symbols', 'code', 'codes', 'company', 'companies', 'ticker', 'name');
const LIMIT_NAMES = alsoNamed('top', 'count', 'max', 'max_results', 'top_n');
const stocksProperty = (what: string): object => ({ type: 'string', description: `${what}, comma-separated, up to ${MAX_STOCKS}: code or name (2330, 台積電, 環球晶)`, ...STOCKS_NAMES });

export const STOCK_TOOLS: Tool[] = [
  {
    name: 'tw_stock_snapshot',
    description:
      "A Taiwan stock or ETF at a glance: last close, 籌碼, PE, yield, monthly revenue, ex-dividend day, disposal status (處置股). For named 上市 and 上櫃 stocks, with PB, growth, recent announcements; 籌碼 = 融資融券, 千張大戶, and 三大法人 for 上櫃 only. Not a live quote.",
    inputSchema: {
      type: 'object',
      properties: {
        stocks: stocksProperty('Stocks'),
        fields: { type: 'string', description: `Only these parts, comma-separated: ${SNAPSHOT_FIELDS.join(', ')}. Leave out for all`, ...alsoNamed('field', 'include', 'sections') },
      },
      required: ['stocks'],
    },
    annotations: { title: 'Look up Taiwan stocks', ...READ_ONLY },
  },
  {
    name: 'tw_stock_revenue',
    description:
      'Rank, filter or read Taiwan companies\' monthly revenue (月營收): growth, size, market, industry. Every listed and OTC company, or named ones. Growth is worked out from the official amounts. Companies file by the 10th of the next month, so early in a month few have reported.',
    inputSchema: {
      type: 'object',
      properties: {
        stocks: stocksProperty('Only these companies'),
        market: { type: 'string', enum: ['twse', 'tpex'], description: 'twse = 上市, tpex = 上櫃; leave out for both', ...MARKET_WORDS() },
        industry: { type: 'string', description: 'Official industry name or part of it (半導體業, 航運業)', ...alsoNamed('sector') },
        min_yoy_pct: { type: 'number', description: 'Year-on-year growth of at least this many percent', ...alsoNamed('min_yoy', 'yoy_min') },
        max_yoy_pct: { type: 'number', description: 'Year-on-year growth of at most this many percent', ...alsoNamed('max_yoy', 'yoy_max') },
        min_mom_pct: { type: 'number', description: 'Month-on-month growth of at least this many percent', ...alsoNamed('min_mom', 'mom_min') },
        min_ytd_yoy_pct: { type: 'number', description: 'Year-to-date growth of at least this many percent', ...alsoNamed('min_ytd', 'min_ytd_pct') },
        min_revenue_ntd_million: { type: 'number', description: 'Monthly revenue of at least this many million NT dollars; use it to leave out tiny companies', ...alsoNamed('min_revenue') },
        sort: { type: 'string', enum: [...REVENUE_SORTS], description: 'yoy (default), mom, ytd or revenue', ...alsoNamed('sort_by', 'order_by'), ...enumAliases({ yoy: ['yoy_pct', '年增率', '年增'], mom: ['mom_pct', '月增率', '月增'], ytd: ['ytd_yoy_pct', '累計年增'], revenue: ['amount', 'size', '營收'] }) },
        order: { type: 'string', enum: ['desc', 'asc'], description: 'desc (default) = highest first; asc = steepest fall first', ...enumAliases({ desc: ['descending', 'highest'], asc: ['ascending', 'lowest'] }) },
        limit: { type: 'number', description: `Companies to return, 1-${MAX_ROWS}; default 20`, ...LIMIT_NAMES },
      },
    },
    annotations: { title: 'Rank Taiwan monthly revenue', ...READ_ONLY },
  },
  {
    name: 'tw_stock_news',
    description:
      `Taiwan companies' material announcements (重大訊息) by company, words or days. Their text on request (its first 1,500 characters). The official files come out one day later for 上市 and two for 上櫃, and are collected from the day the connector was switched on (up to ${NEWS_KEEP_DAYS} days): days_checked says which days were searched.`,
    inputSchema: {
      type: 'object',
      properties: {
        stocks: stocksProperty('Only these companies'),
        query: { type: 'string', description: 'Words the announcement must contain, space-separated (法人說明會, 現金股利, 庫藏股)', ...alsoNamed('keyword', 'keywords', 'q', 'search') },
        days: { type: 'number', description: `Days back from today, 1-${NEWS_KEEP_DAYS}; default 7`, ...alsoNamed('period', 'since_days') },
        full_text: { type: 'boolean', description: 'true adds each announcement\'s text; use it for one or a few companies', ...alsoNamed('include_text', 'details') },
        limit: { type: 'number', description: `Announcements to return, 1-${MAX_ROWS}; default 20`, ...LIMIT_NAMES },
      },
    },
    annotations: { title: 'Search Taiwan company announcements', ...READ_ONLY },
  },
  {
    name: 'tw_stock_financials',
    description:
      'A Taiwan company\'s latest quarterly report (財報、季報): EPS, revenue, profit, margins, debt ratio, book value. For named listed and OTC companies. Income figures are accumulated from January to the end of that quarter, not that quarter alone.',
    inputSchema: { type: 'object', properties: { stocks: stocksProperty('Companies') }, required: ['stocks'] },
    annotations: { title: 'Read Taiwan company financials', ...READ_ONLY },
  },
  {
    name: 'tw_stock_dividends',
    description:
      'Which Taiwan stocks go ex-dividend (除權息) soon, and how much each pays. All or named stocks of both exchanges, companies apart from funds (ETFs, REITs), each row saying dividend (息), rights (權) or both; for named 上市 companies also the dividends their boards decided for each period. Give days for a period such as the next two weeks.',
    inputSchema: {
      type: 'object',
      properties: {
        stocks: stocksProperty('Only these stocks'),
        from: { type: 'string', description: 'First ex-dividend day, YYYY-MM-DD; leave out for today', ...alsoNamed('start', 'start_date', 'date_from', 'from_date') },
        to: { type: 'string', description: 'Last ex-dividend day, YYYY-MM-DD', ...alsoNamed('end', 'end_date', 'date_to', 'to_date') },
        days: { type: 'number', description: 'Instead of to: this many days from from (14 = two weeks)' },
        limit: { type: 'number', description: `Companies and funds to return, each 1-${MAX_ROWS}; default 30`, ...LIMIT_NAMES },
      },
    },
    annotations: { title: 'List Taiwan ex-dividend days', ...READ_ONLY },
  },
];

function MARKET_WORDS(): ReturnType<typeof enumAliases> {
  return enumAliases({ twse: ['上市', 'listed', 'tse', 'twse_listed'], tpex: ['上櫃', 'otc', 'gtsm'] });
}

type Args = Record<string, unknown>;

function list(args: Args, key: string, max = Number.POSITIVE_INFINITY): string[] | undefined {
  const value = args[key];
  if (value === undefined || value === null || value === '') return undefined;
  const items = (Array.isArray(value) ? value : [value]).flatMap((item) => String(item).split(/[,，、;；\n]/u)).map((item) => item.trim()).filter(Boolean);
  if (items.length === 0) {
    if (typeof value === 'string' && value.trim()) throw new Error(`${key} names nothing: give a code or name, or leave it out`);
    return undefined;
  }
  if (items.length > max) throw new Error(`${key} takes up to ${max}; got ${items.length}. Ask in several calls.`);
  return [...new Set(items)];
}

function required(args: Args, key: string): string[] {
  const items = list(args, key, MAX_STOCKS);
  if (!items) throw new Error(`${key} is required: a stock code or name`);
  return items;
}

function optionalNumber(args: Args, key: string): number | undefined {
  const value = args[key];
  if (value === undefined || value === null || value === '') return undefined;
  const number = numberOrNull(typeof value === 'string' ? value.replace(/%$/u, '') : value);
  if (number === null) throw new Error(`${key} must be a number`);
  return number;
}

function count(args: Args, key: string, fallback: number, max: number): number {
  return Math.min(Math.max(Math.round(optionalNumber(args, key) ?? fallback), 1), max);
}

function option<T extends string>(args: Args, key: string, options: readonly T[]): T | undefined {
  const value = args[key];
  if (value === undefined || value === null || value === '') return undefined;
  const match = options.find((item) => item === String(value).trim().toLowerCase());
  if (!match) throw new Error(`${key} must be one of ${options.join(', ')}`);
  return match;
}

function day(args: Args, key: string): string | undefined {
  const value = args[key];
  if (value === undefined || value === null || value === '') return undefined;
  const text = String(value).trim();
  if (!isIsoDate(text)) throw new Error(`${key} must be a real date, YYYY-MM-DD`);
  return text;
}

function snapshotFields(args: Args): readonly SnapshotField[] {
  const asked = list(args, 'fields');
  if (!asked) return SNAPSHOT_FIELDS;
  const unknown = asked.filter((field) => !(SNAPSHOT_FIELDS as readonly string[]).includes(field));
  if (unknown.length > 0) throw new Error(`fields takes ${SNAPSHOT_FIELDS.join(', ')}; not ${unknown.join(', ')}`);
  return asked as SnapshotField[];
}

export function createStockMcpServer(service: StockService): ToolServer {
  return createToolServer({
    name: STOCK_SERVER_NAME,
    tools: STOCK_TOOLS,
    dispatch: async (name, args) => {
      switch (name) {
        case 'tw_stock_snapshot':
          return service.snapshot(required(args, 'stocks'), snapshotFields(args));
        case 'tw_stock_revenue': {
          const minMillion = optionalNumber(args, 'min_revenue_ntd_million');
          return service.revenue({
            stocks: list(args, 'stocks', MAX_STOCKS), market: option<Market>(args, 'market', ['twse', 'tpex']),
            industry: typeof args.industry === 'string' && args.industry.trim() ? args.industry.trim() : undefined,
            minYoy: optionalNumber(args, 'min_yoy_pct'), maxYoy: optionalNumber(args, 'max_yoy_pct'), minMom: optionalNumber(args, 'min_mom_pct'),
            minYtd: optionalNumber(args, 'min_ytd_yoy_pct'), minRevenueThousand: minMillion === undefined ? undefined : minMillion * 1_000,
            sort: option<RevenueSort>(args, 'sort', REVENUE_SORTS) ?? 'yoy', ascending: option(args, 'order', ['desc', 'asc']) === 'asc', limit: count(args, 'limit', 20, MAX_ROWS),
          });
        }
        case 'tw_stock_news':
          return service.announcements({
            stocks: list(args, 'stocks', MAX_STOCKS), words: typeof args.query === 'string' ? args.query.split(/\s+/u).filter(Boolean) : undefined,
            days: count(args, 'days', 7, NEWS_KEEP_DAYS), fullText: args.full_text === true || args.full_text === 'true', limit: count(args, 'limit', 20, MAX_ROWS),
          });
        case 'tw_stock_financials':
          return service.financials(required(args, 'stocks'));
        case 'tw_stock_dividends': {
          const from = day(args, 'from');
          const days = optionalNumber(args, 'days');
          const to = day(args, 'to') ?? (days === undefined ? undefined : addDays(from ?? service.today(), Math.max(Math.round(days), 0)));
          if (from && to && from > to) throw new Error('from must not be after to');
          return service.dividends({ stocks: list(args, 'stocks', MAX_STOCKS), from, to, limit: count(args, 'limit', 30, MAX_ROWS) });
        }
        default:
          throw new Error(`Unknown tool: ${name}`);
      }
    },
  });
}
