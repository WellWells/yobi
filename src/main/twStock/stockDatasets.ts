import { decodeHtmlEntities } from '../htmlEntities';
import type { Dataset } from '../twData/datasetStore';
import { compactTime, csvRecords, jsonRecords, numberOrNull, rocDay, rocMonth } from '../twData/twValues';
import { addDays } from '../rail/railTime';
import { round2 } from './stockMath';
import type {
  CompanyRow, DisposalRow, DividendDecisionRow, ExDividendRow, HolderRow, InstitutionRow, MarginRow, Market, NewsFile, QuoteRow, RevenueRow, StatementField, StatementRow, ValuationRow,
} from './stockTypes';

const TWSE = 'https://openapi.twse.com.tw/v1/';
const TPEX = 'https://www.tpex.org.tw/openapi/v1/';
const PAGES: Readonly<Record<Market, string>> = { twse: 'https://www.twse.com.tw/', tpex: 'https://www.tpex.org.tw/' };
const PUBLISHERS: Readonly<Record<Market, string>> = { twse: '臺灣證券交易所', tpex: '證券櫃檯買賣中心' };
const MOPS_PAGE = 'https://mops.twse.com.tw/';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const FRESH_MS = 15 * MINUTE;
const DAILY_STALE_MS = 4 * DAY;
const MAX_BYTES = 40_000_000;

type Raw = Record<string, unknown>;
const text = (value: unknown): string => decodeHtmlEntities(String(value ?? '')).trim();
const SHARE_CODE = /^(?:\d{4}|00\d{2,4}[A-Z]?)$/u;

function listFile<R>(spec: {
  id: string; market: Market; path: string; title: string; needed: readonly string[];
  aliases?: Readonly<Record<string, string>>;
  row: (raw: Raw) => R | null; day: (raw: Raw) => string | null; roster?: boolean; page?: string;
}): Dataset<{ day: string | null; rows: R[] }> {
  return {
    id: spec.id,
    name: `${PUBLISHERS[spec.market]}：${spec.title}`,
    url: `${spec.market === 'twse' ? TWSE : TPEX}${spec.path}`,
    page: spec.page ?? PAGES[spec.market],
    freshMs: FRESH_MS,
    maxStaleMs: DAILY_STALE_MS,
    maxBytes: MAX_BYTES,
    parse: (body) => {
      const raws = jsonRecords(body, spec.needed, spec.aliases);
      return { day: raws.length > 0 ? spec.day(raws[0]) : null, rows: raws.map(spec.row).filter((row): row is NonNullable<typeof row> => row !== null) as R[] };
    },
    dataDate: (value) => value.day,
    ...(spec.roster ? { rosterSize: (value: { rows: R[] }) => value.rows.length } : {}),
  };
}

const COMPANIES = {
  twse: listFile<CompanyRow>({
    id: 'twse-companies', market: 'twse', path: 'opendata/t187ap03_L', title: '上市公司基本資料', roster: true,
    needed: ['出表日期', '公司代號', '公司名稱', '公司簡稱'],
    day: (raw) => rocDay(raw['出表日期']),
    row: (raw) => ({
      market: 'twse', code: text(raw['公司代號']), name: text(raw['公司簡稱']), fullName: text(raw['公司名稱']),
      englishName: text(raw['英文簡稱']), taxId: text(raw['營利事業統一編號']),
    }),
  }),
  tpex: listFile<CompanyRow>({
    id: 'tpex-companies', market: 'tpex', path: 'mopsfin_t187ap03_O', title: '上櫃公司基本資料', roster: true,
    needed: ['Date', 'SecuritiesCompanyCode', 'CompanyName', 'CompanyAbbreviation'],
    day: (raw) => rocDay(raw.Date),
    row: (raw) => ({
      market: 'tpex', code: text(raw.SecuritiesCompanyCode), name: text(raw.CompanyAbbreviation), fullName: text(raw.CompanyName),
      englishName: text(raw.Symbol), taxId: text(raw['UnifiedBusinessNo.']),
    }),
  }),
};

const QUOTES = {
  twse: listFile<QuoteRow>({
    id: 'twse-quotes', market: 'twse', path: 'exchangeReport/STOCK_DAY_ALL', title: '上市個股日成交資訊', roster: true,
    needed: ['Date', 'Code', 'Name', 'ClosingPrice', 'Change'],
    day: (raw) => rocDay(raw.Date),
    row: (raw) => (SHARE_CODE.test(text(raw.Code)) ? {
      code: text(raw.Code), name: text(raw.Name), day: rocDay(raw.Date), open: numberOrNull(raw.OpeningPrice), high: numberOrNull(raw.HighestPrice),
      low: numberOrNull(raw.LowestPrice), close: numberOrNull(raw.ClosingPrice), change: numberOrNull(raw.Change), volume: numberOrNull(raw.TradeVolume),
    } : null),
  }),
  tpex: listFile<QuoteRow>({
    id: 'tpex-quotes', market: 'tpex', path: 'tpex_mainboard_daily_close_quotes', title: '上櫃股票收盤行情', roster: true,
    needed: ['Date', 'SecuritiesCompanyCode', 'CompanyName', 'Close', 'Change'],
    day: (raw) => rocDay(raw.Date),
    row: (raw) => (SHARE_CODE.test(text(raw.SecuritiesCompanyCode)) ? {
      code: text(raw.SecuritiesCompanyCode), name: text(raw.CompanyName), day: rocDay(raw.Date), open: numberOrNull(raw.Open), high: numberOrNull(raw.High),
      low: numberOrNull(raw.Low), close: numberOrNull(raw.Close), change: numberOrNull(raw.Change), volume: numberOrNull(raw.TradingShares),
    } : null),
  }),
};

const VALUATIONS = {
  twse: listFile<ValuationRow>({
    id: 'twse-valuations', market: 'twse', path: 'exchangeReport/BWIBBU_ALL', title: '上市個股本益比、殖利率及股價淨值比', roster: true,
    needed: ['Date', 'Code', 'PEratio', 'DividendYield', 'PBratio'],
    day: (raw) => rocDay(raw.Date),
    row: (raw) => ({ code: text(raw.Code), day: rocDay(raw.Date), pe: numberOrNull(raw.PEratio), pb: numberOrNull(raw.PBratio), yieldPct: numberOrNull(raw.DividendYield) }),
  }),
  tpex: listFile<ValuationRow>({
    id: 'tpex-valuations', market: 'tpex', path: 'tpex_mainboard_peratio_analysis', title: '上櫃股票本益比、殖利率及股價淨值比', roster: true,
    needed: ['Date', 'SecuritiesCompanyCode', 'PriceEarningRatio', 'YieldRatio', 'PriceBookRatio'],
    day: (raw) => rocDay(raw.Date),
    row: (raw) => ({
      code: text(raw.SecuritiesCompanyCode), day: rocDay(raw.Date), pe: numberOrNull(raw.PriceEarningRatio), pb: numberOrNull(raw.PriceBookRatio),
      yieldPct: numberOrNull(raw.YieldRatio),
    }),
  }),
};

const revenueFile = (market: Market, path: string, title: string): Dataset<{ day: string | null; rows: RevenueRow[] }> => listFile<RevenueRow>({
  id: `${market}-revenue`, market, path, title, roster: true, page: MOPS_PAGE,
  needed: ['出表日期', '資料年月', '公司代號', '產業別', '營業收入-當月營收', '營業收入-去年當月營收', '累計營業收入-當月累計營收'],
  day: (raw) => rocDay(raw['出表日期']),
  row: (raw) => ({
    market, code: text(raw['公司代號']), name: text(raw['公司名稱']), industry: text(raw['產業別']), month: rocMonth(raw['資料年月']),
    current: numberOrNull(raw['營業收入-當月營收']), previousMonth: numberOrNull(raw['營業收入-上月營收']),
    sameMonthLastYear: numberOrNull(raw['營業收入-去年當月營收']), yearToDate: numberOrNull(raw['累計營業收入-當月累計營收']),
    yearToDateLastYear: numberOrNull(raw['累計營業收入-去年累計營收']), note: text(raw['備註']).replace(/^[-－無]。?$/u, ''),
  }),
});
const REVENUES = {
  twse: revenueFile('twse', 'opendata/t187ap05_L', '上市公司每月營業收入彙總表'),
  tpex: revenueFile('tpex', 'mopsfin_t187ap05_O', '上櫃公司每月營業收入彙總表'),
};

function aboveZero(value: unknown): number | null {
  const number = numberOrNull(value);
  return number !== null && number > 0 ? number : null;
}

const EX_DIVIDENDS = {
  twse: listFile<ExDividendRow>({
    id: 'twse-ex-dividends-2', market: 'twse', path: 'exchangeReport/TWT48U_ALL', title: '上市股票除權除息預告表',
    needed: ['Date', 'Code', 'Exdividend', 'CashDividend', 'StockDividendRatio', 'StockHoldingRatio', 'SubscriptionPricePerShare'],
    day: () => null,
    row: (raw) => ({
      market: 'twse', code: text(raw.Code), name: text(raw.Name), day: rocDay(raw.Date), kind: text(raw.Exdividend),
      cashPerShare: numberOrNull(raw.CashDividend), stockRatio: numberOrNull(raw.StockDividendRatio),
      buyPer1000: aboveZero(raw.StockHoldingRatio), buyPrice: aboveZero(raw.SubscriptionPricePerShare),
    }),
  }),
  tpex: listFile<ExDividendRow>({
    id: 'tpex-ex-dividends-2', market: 'tpex', path: 'tpex_exright_prepost', title: '上櫃股票除權除息預告表',
    needed: ['ExRrightsExDividendDate', 'SecuritiesCompanyCode', 'ExRrightsExDividend', 'CashDividend', 'StockDividendRatio', 'SubscribedProRataInThousandShares', 'SubscriptionPricePerShare'],
    day: () => null,
    row: (raw) => ({
      market: 'tpex', code: text(raw.SecuritiesCompanyCode), name: text(raw.CompanyName), day: rocDay(raw.ExRrightsExDividendDate),
      kind: text(raw.ExRrightsExDividend).replace(/^除/u, ''), cashPerShare: numberOrNull(raw.CashDividend), stockRatio: numberOrNull(raw.StockDividendRatio),
      buyPer1000: aboveZero(raw.SubscribedProRataInThousandShares), buyPrice: aboveZero(raw.SubscriptionPricePerShare),
    }),
  }),
};

function sumOf(raw: Raw, columns: readonly string[]): number | null {
  const parts = columns.map((column) => numberOrNull(raw[column]));
  return parts.includes(null) ? null : parts.reduce<number>((total, part) => total + (part ?? 0), 0);
}
const CASH_PARTS = ['股東配發-盈餘分配之現金股利(元/股)', '股東配發-法定盈餘公積發放之現金(元/股)', '股東配發-資本公積發放之現金(元/股)'];
const STOCK_PARTS = ['股東配發-盈餘轉增資配股(元/股)', '股東配發-法定盈餘公積轉增資配股(元/股)', '股東配發-資本公積轉增資配股(元/股)'];

const DIVIDEND_DECISIONS = listFile<DividendDecisionRow>({
  id: 'twse-dividend-decisions', market: 'twse', path: 'opendata/t187ap45_L', title: '上市公司股利分派情形', roster: true, page: MOPS_PAGE,
  needed: ['出表日期', '公司代號', '決議（擬議）進度', '股利年度', '股利所屬年(季)度', ...CASH_PARTS, ...STOCK_PARTS],
  day: (raw) => rocDay(raw['出表日期']),
  row: (raw) => ({
    code: text(raw['公司代號']), name: text(raw['公司名稱']), stage: text(raw['決議（擬議）進度']).replace(/<br>/giu, ''),
    period: numberOrNull(raw['股利年度']) === null ? null : `${Number(raw['股利年度']) + 1_911} ${text(raw['股利所屬年(季)度'])}`, boardDay: rocDay(raw['董事會（擬議）股利分派日']),
    cashPerShare: sumOf(raw, CASH_PARTS),
    stockPerShare: sumOf(raw, STOCK_PARTS),
  }),
});

const DISPOSALS = {
  twse: listFile<DisposalRow>({
    id: 'twse-disposals', market: 'twse', path: 'announcement/punish', title: '上市公布處置有價證券',
    needed: ['Date', 'Code', 'DispositionPeriod', 'ReasonsOfDisposition', 'Detail'],
    day: () => null,
    row: (raw) => (text(raw.Code) ? {
      market: 'twse', code: text(raw.Code), name: text(raw.Name), announced: rocDay(raw.Date), period: disposalPeriod(raw.DispositionPeriod),
      reason: text(raw.ReasonsOfDisposition), measures: text(raw.Detail),
    } : null),
  }),
  tpex: listFile<DisposalRow>({
    id: 'tpex-disposals', market: 'tpex', path: 'tpex_disposal_information', title: '上櫃處置有價證券資訊',
    needed: ['Date', 'SecuritiesCompanyCode', 'DispositionPeriod', 'DispositionReasons', 'DisposalCondition'],
    day: () => null,
    row: (raw) => (text(raw.SecuritiesCompanyCode) ? {
      market: 'tpex', code: text(raw.SecuritiesCompanyCode), name: text(raw.CompanyName), announced: rocDay(raw.Date), period: disposalPeriod(raw.DispositionPeriod),
      reason: text(raw.DispositionReasons), measures: text(raw.DisposalCondition),
    } : null),
  }),
};

const blankIsZero = (value: unknown): number | null => (typeof value === 'string' && value.trim() === '' ? 0 : numberOrNull(value));

const MARGINS = {
  twse: listFile<MarginRow>({
    id: 'twse-margins', market: 'twse', path: 'exchangeReport/MI_MARGN', title: '集中市場融資融券餘額', roster: true,
    needed: ['股票代號', '融資前日餘額', '融資今日餘額', '融券前日餘額', '融券今日餘額'],
    day: () => null,
    row: (raw) => ({
      code: text(raw['股票代號']), day: null, margin: blankIsZero(raw['融資今日餘額']), marginBefore: blankIsZero(raw['融資前日餘額']),
      short: blankIsZero(raw['融券今日餘額']), shortBefore: blankIsZero(raw['融券前日餘額']),
    }),
  }),
  tpex: listFile<MarginRow>({
    id: 'tpex-margins', market: 'tpex', path: 'tpex_mainboard_margin_balance', title: '上櫃股票融資融券餘額', roster: true,
    needed: ['Date', 'SecuritiesCompanyCode', 'MarginPurchaseBalancePreviousDay', 'MarginPurchaseBalance', 'ShortSaleBalancePreviousDay', 'ShortSaleBalance'],
    day: (raw) => rocDay(raw.Date),
    row: (raw) => ({
      code: text(raw.SecuritiesCompanyCode), day: rocDay(raw.Date), margin: numberOrNull(raw.MarginPurchaseBalance), marginBefore: numberOrNull(raw.MarginPurchaseBalancePreviousDay),
      short: numberOrNull(raw.ShortSaleBalance), shortBefore: numberOrNull(raw.ShortSaleBalancePreviousDay),
    }),
  }),
};

const INSTITUTIONS = listFile<InstitutionRow>({
  id: 'tpex-institutions', market: 'tpex', path: 'tpex_3insti_daily_trading', title: '上櫃股票三大法人買賣明細資訊', roster: true,
  needed: [
    'Date', 'SecuritiesCompanyCode', 'ForeignInvestorsInclude MainlandAreaInvestors-Difference', 'SecuritiesInvestmentTrustCompanies-Difference', 'Dealers-Difference', 'TotalDifference',
  ],
  day: (raw) => rocDay(raw.Date),
  row: (raw) => (SHARE_CODE.test(text(raw.SecuritiesCompanyCode)) ? {
    code: text(raw.SecuritiesCompanyCode), day: rocDay(raw.Date), foreign: numberOrNull(raw['ForeignInvestorsInclude MainlandAreaInvestors-Difference']),
    trust: numberOrNull(raw['SecuritiesInvestmentTrustCompanies-Difference']), dealers: numberOrNull(raw['Dealers-Difference']), total: numberOrNull(raw.TotalDifference),
  } : null),
});

const [BRACKET_400, BRACKET_1000, BRACKET_TOTAL] = [12, 15, 17];

function holderRows(body: Buffer): HolderRow[] {
  const byCode = new Map<string, { day: string; brackets: Map<number, { people: number; shares: number }> }>();
  for (const raw of csvRecords(body.toString('utf8'), ['資料日期', '證券代號', '持股分級', '人數', '股數'])) {
    const code = raw['證券代號'];
    if (!SHARE_CODE.test(code)) continue;
    const [bracket, people, shares] = [numberOrNull(raw['持股分級']), numberOrNull(raw['人數']), numberOrNull(raw['股數'])];
    if (bracket === null || people === null || shares === null) throw new Error(`cannot read the row of ${code}`);
    const held = byCode.get(code) ?? { day: raw['資料日期'].replace(/^(\d{4})(\d{2})(\d{2})$/u, '$1-$2-$3'), brackets: new Map() };
    held.brackets.set(bracket, { people, shares });
    byCode.set(code, held);
  }
  return [...byCode].flatMap(([code, { day, brackets }]) => {
    const large = Array.from({ length: BRACKET_1000 - BRACKET_400 + 1 }, (_, i) => brackets.get(BRACKET_400 + i));
    const [top, total] = [brackets.get(BRACKET_1000), brackets.get(BRACKET_TOTAL)];
    if (!top || !total || total.shares <= 0 || large.includes(undefined)) return [];
    const share = (shares: number): number => round2((shares / total.shares) * 100);
    return [{ code, day, holders: total.people, over400Pct: share(large.reduce((sum, one) => sum + (one?.shares ?? 0), 0)), over1000Pct: share(top.shares), over1000Holders: top.people }];
  });
}

const HOLDERS: Dataset<{ day: string | null; rows: HolderRow[] }> = {
  id: 'tdcc-holders-2',
  name: '臺灣集中保管結算所：集保戶股權分散表',
  url: 'https://opendata.tdcc.com.tw/getOD.ashx?id=1-5',
  page: 'https://www.tdcc.com.tw/portal/zh/smWeb/qryStock',
  freshMs: 6 * 60 * MINUTE,
  maxStaleMs: 10 * DAY,
  maxBytes: MAX_BYTES,
  parse: (body) => {
    const rows = holderRows(body);
    return { day: rows[0]?.day ?? null, rows };
  },
  dataDate: (value) => value.day,
  rosterSize: (value) => value.rows.length,
};

function disposalPeriod(raw: unknown): string {
  const days = text(raw).split(/[～~]/u).map((part) => rocDay(part));
  return days.length === 2 && days[0] && days[1] ? `${days[0]}/${days[1]}` : text(raw);
}

const STATEMENT_COLUMNS: Readonly<Record<StatementField, readonly string[]>> = {
  revenue: ['營業收入', '收益', '淨收益', '收入'],
  grossProfit: ['營業毛利（毛損）淨額', '營業毛利（毛損）'],
  operatingIncome: ['營業利益（損失）', '營業利益'],
  pretaxIncome: ['稅前淨利（淨損）', '繼續營業單位稅前淨利（淨損）', '繼續營業單位稅前損益', '繼續營業單位稅前純益（純損）'],
  netIncome: ['本期淨利（淨損）', '本期稅後淨利（淨損）'],
  netIncomeToParent: ['淨利（淨損）歸屬於母公司業主', '淨利（損）歸屬於母公司業主'],
  eps: ['基本每股盈餘（元）'],
  assets: ['資產總計', '資產總額'],
  liabilities: ['負債總計', '負債總額'],
  equity: ['權益總計', '權益總額'],
  bookValuePerShare: ['每股參考淨值'],
};

const ROUNDING = 5;

function contradicted(raw: Raw, values: StatementRow['values']): StatementField[] {
  const read = (...columns: string[]): number | null => columns.map((column) => numberOrNull(raw[column])).find((value) => value !== null) ?? null;
  const differs = (a: number, b: number): boolean => Math.abs(a - b) > ROUNDING;
  const fields: StatementField[] = [];
  const [interest, other, net] = [read('利息淨收益'), read('利息以外淨收益'), read('淨收益')];
  if (interest !== null && other !== null && net !== null && differs(interest + other, net)) fields.push('revenue', 'pretaxIncome');
  const [tax, continuing] = [read('所得稅費用（利益）', '所得稅（費用）利益'), read('繼續營業單位本期淨利（淨損）', '繼續營業單位本期稅後淨利（淨損）')];
  const pretax = values.pretaxIncome;
  if (pretax !== undefined && tax !== null && continuing !== null && differs(pretax - tax, continuing) && differs(pretax + tax, continuing)) fields.push('pretaxIncome');
  const { assets, liabilities, equity } = values;
  if (assets !== undefined && liabilities !== undefined && equity !== undefined && differs(liabilities + equity, assets)) fields.push('assets', 'liabilities', 'equity');
  return [...new Set(fields)];
}

const STATEMENT_ALIASES = { Date: '出表日期', Year: '年度', Season: '季別', SecuritiesCompanyCode: '公司代號', CompanyName: '公司名稱' } as const;

export type Industry = 'ci' | 'basi' | 'bd' | 'fh' | 'ins' | 'mim';
const INDUSTRY_NAMES: Readonly<Record<Industry, string>> = { ci: '一般業', basi: '銀行業', bd: '證券業', fh: '金控業', ins: '保險業', mim: '異業' };

function statementFile(market: Market, kind: 'income' | 'balance', industry: Industry): Dataset<{ day: string | null; rows: StatementRow[] }> {
  const report = kind === 'income' ? 't187ap06' : 't187ap07';
  return listFile<StatementRow>({
    id: `${market}-${kind}-${industry}`, market, title: `${market === 'twse' ? '上市' : '上櫃'}公司${kind === 'income' ? '綜合損益表' : '資產負債表'}（${INDUSTRY_NAMES[industry]}）`, page: MOPS_PAGE,
    path: market === 'twse' ? `opendata/${report}_L_${industry}` : `mopsfin_${report}_O_${industry}`,
    needed: ['公司代號', '年度', '季別'], aliases: STATEMENT_ALIASES, day: (raw) => rocDay(raw['出表日期']),
    row: (raw) => {
      const values: StatementRow['values'] = {};
      for (const [field, columns] of Object.entries(STATEMENT_COLUMNS) as [StatementField, readonly string[]][]) {
        const value = columns.map((column) => numberOrNull(raw[column])).find((number) => number !== null);
        if (value !== undefined && value !== null) values[field] = value;
      }
      const code = text(raw['公司代號']);
      const [year, quarter] = [numberOrNull(raw['年度']), numberOrNull(raw['季別'])];
      if (!code || year === null || quarter === null) return null;
      const withheld = contradicted(raw, values);
      for (const field of withheld) delete values[field];
      return { market, code, name: text(raw['公司名稱']), year: year + 1_911, quarter, values, withheld };
    },
  });
}

const statementFiles = (market: Market): Record<Industry, ReturnType<typeof statementFile>[]> => Object.fromEntries(
  (Object.keys(INDUSTRY_NAMES) as Industry[]).map((industry) => [industry, [statementFile(market, 'income', industry), statementFile(market, 'balance', industry)]]),
) as Record<Industry, ReturnType<typeof statementFile>[]>;
const STATEMENTS = { twse: statementFiles('twse'), tpex: statementFiles('tpex') };

const MIXED: ReadonlySet<string> = new Set(['1409', '1718', '2207', '2905']);

export function industriesOf({ code, name, fullName }: { code: string; name: string; fullName?: string }): Industry[] {
  const full = fullName || name;
  const likely: Industry = MIXED.has(code) ? 'mim' : /金融控股|金控/u.test(full) ? 'fh' : /銀行|票券/u.test(full) ? 'basi' : /證券|期貨/u.test(full) ? 'bd' : /保險/u.test(full) ? 'ins' : 'ci';
  return [likely, ...(Object.keys(INDUSTRY_NAMES) as Industry[]).filter((industry) => industry !== likely)];
}

function newsFile(market: Market, path: string, title: string): Dataset<NewsFile> {
  const keys = market === 'twse' ? { made: '出表日期', code: '公司代號', name: '公司名稱' } : { made: 'Date', code: 'SecuritiesCompanyCode', name: 'CompanyName' };
  return {
    id: `${market}-news`,
    name: `${PUBLISHERS[market]}：${title}`,
    url: `${market === 'twse' ? TWSE : TPEX}${path}`,
    page: MOPS_PAGE,
    freshMs: FRESH_MS,
    maxStaleMs: DAILY_STALE_MS,
    maxBytes: MAX_BYTES,
    parse: (body) => {
      const raws = jsonRecords(body, [keys.made, keys.code, '發言日期', '發言時間', '主旨', '說明']);
      const made = raws.length > 0 ? rocDay(raws[0][keys.made]) : null;
      let unreadable = 0;
      const rows = raws.flatMap((raw) => {
        const [code, day] = [text(raw[keys.code]), rocDay(raw['發言日期'])];
        if (!code || !day) {
          if (code || text(raw['發言日期']) || text(raw['主旨'])) unreadable += 1;
          return [];
        }
        return [{
          market, code, name: text(raw[keys.name]), day, time: compactTime(raw['發言時間']) ?? '', subject: text(raw['主旨']).replace(/\s*\r?\n\s*/gu, ''),
          clause: text(raw['符合條款']), eventDay: rocDay(raw['事實發生日']), body: text(raw['說明']).replace(/\r\n/gu, '\n'),
        }];
      });
      return { coveredDay: made ? addDays(made, -1) : null, rows, unreadable };
    },
    dataDate: (value) => value.coveredDay,
  };
}
const NEWS = {
  twse: newsFile('twse', 'opendata/t187ap04_L', '上市公司每日重大訊息'),
  tpex: newsFile('tpex', 'mopsfin_t187ap04_O', '上櫃公司每日重大訊息'),
};

export const STOCK_DATASETS = {
  companies: COMPANIES, quotes: QUOTES, valuations: VALUATIONS, revenues: REVENUES, exDividends: EX_DIVIDENDS, dividendDecisions: DIVIDEND_DECISIONS,
  disposals: DISPOSALS, margins: MARGINS, institutions: INSTITUTIONS, holders: HOLDERS, statements: STATEMENTS, news: NEWS,
} as const;
