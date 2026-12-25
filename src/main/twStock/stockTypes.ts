export type Market = 'twse' | 'tpex';

export interface CompanyRow {
  market: Market;
  code: string;
  name: string;
  fullName: string;
  englishName: string;
  taxId: string;
}

export interface QuoteRow {
  code: string;
  name: string;
  day: string | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  change: number | null;
  volume: number | null;
}

export interface ValuationRow { code: string; day: string | null; pe: number | null; pb: number | null; yieldPct: number | null }

export interface RevenueRow {
  market: Market;
  code: string;
  name: string;
  industry: string;
  month: string | null;
  current: number | null;
  previousMonth: number | null;
  sameMonthLastYear: number | null;
  yearToDate: number | null;
  yearToDateLastYear: number | null;
  note: string;
}

export interface ExDividendRow {
  market: Market;
  code: string;
  name: string;
  day: string | null;
  kind: string;
  cashPerShare: number | null;
  stockRatio: number | null;
  buyPer1000: number | null;
  buyPrice: number | null;
}

export interface DividendDecisionRow {
  code: string;
  name: string;
  stage: string;
  period: string | null;
  boardDay: string | null;
  cashPerShare: number | null;
  stockPerShare: number | null;
}

export interface StatementRow {
  market: Market;
  code: string;
  name: string;
  year: number;
  quarter: number;
  values: Partial<Record<StatementField, number>>;
  withheld: StatementField[];
}

export type StatementField =
  | 'revenue' | 'grossProfit' | 'operatingIncome' | 'pretaxIncome' | 'netIncome' | 'netIncomeToParent' | 'eps'
  | 'assets' | 'liabilities' | 'equity' | 'bookValuePerShare';

export interface MarginRow {
  code: string;
  day: string | null;
  margin: number | null;
  marginBefore: number | null;
  short: number | null;
  shortBefore: number | null;
}

export interface InstitutionRow { code: string; day: string | null; foreign: number | null; trust: number | null; dealers: number | null; total: number | null }

export interface HolderRow { code: string; day: string | null; holders: number; over400Pct: number; over1000Pct: number; over1000Holders: number }

export interface DisposalRow { market: Market; code: string; name: string; announced: string | null; period: string; reason: string; measures: string }

export interface NewsRow {
  market: Market;
  code: string;
  name: string;
  day: string;
  time: string;
  subject: string;
  clause: string;
  eventDay: string | null;
  body: string;
}

export interface NewsFile {
  coveredDay: string | null;
  rows: NewsRow[];
  unreadable: number;
}
