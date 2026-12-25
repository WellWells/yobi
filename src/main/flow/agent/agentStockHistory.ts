import type { TurnStockChart } from '../../../shared/stockChart';
import { withTaiwanMarket } from '../skills/taiwanTechnicals';

export interface LookedUp { tool: string; config: Record<string, string>; observation: string }

const SNAPSHOT = 'mcp:tw_stock_snapshot';
const MOST_AT_ONCE = 3;
const WHOLE = ['price', 'chips', 'revenue', 'valuation'] as const;

function shareOf(observation: string): string | null {
  try {
    const { stocks } = JSON.parse(observation) as { stocks?: unknown };
    if (!Array.isArray(stocks) || stocks.length !== 1) return null;
    const [one] = stocks as Record<string, unknown>[];
    return typeof one.code === 'string' && WHOLE.every((part) => part in one) ? one.code : null;
  } catch {
    return null;
  }
}

const hasHistory = (one: LookedUp, code: string, symbol: string): boolean => one.observation.includes(headOf(symbol))
  || (one.tool === 'stock' && one.observation.split(/"symbol":\s*"/).slice(1)
    .some((part) => new RegExp(`^${code}(?!\\d)`).test(part) && /"history":\s*\{/.test(part)));

export function missingHistory(results: readonly (LookedUp & { ok: boolean })[], earlier: readonly LookedUp[], tried: ReadonlySet<string>): { at: number; symbol: string }[] {
  const missing = new Map<string, number>();
  for (const [at, result] of results.entries()) {
    const code = result.ok && result.tool === SNAPSHOT ? shareOf(result.observation) : null;
    const symbol = code && withTaiwanMarket(code);
    if (!code || !symbol || tried.has(symbol) || missing.has(symbol) || [...earlier, ...results].some((one) => hasHistory(one, code, symbol))) continue;
    missing.set(symbol, at);
  }
  return [...missing].slice(0, MOST_AT_ONCE).map(([symbol, at]) => ({ at, symbol }));
}

export const historyConfig = (symbol: string): Record<string, string> => ({ symbol, period: '6mo' });

const headOf = (symbol: string): string => `HALF-YEAR PRICES of ${symbol} `;

export const withHistory = (observation: string, symbol: string, history: string): string => `${observation}\n\n${headOf(symbol)}(stock tool, period 6mo, already called: do not call it again for these months. What came before them, such as a dividend early this year, is not here: asked about the year, call it with "ytd" or "1y"):\n${history}`;

export const isAddedHistory = (one: { tool: string; thought: string; config: Record<string, string> }): boolean => one.tool === 'stock' && one.thought === '' && one.config.period === '6mo';

export const unaskedChart = (chart: TurnStockChart): TurnStockChart => ({ ...chart, q: 1 });
