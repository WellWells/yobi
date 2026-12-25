import { chartKind, dayNumber, MAX_PRICE_DECIMALS, STOCK_CHART_MAX_BARS, type StockChartRow, type TurnStockChart } from '../../../shared/stockChart';
import { addYears } from './dateSpan';
import { windowEnd, type HistoryBar, type HistoryData, type HistoryRequest } from './marketHistory';
import { taiwanLotShares } from './taiwanTechnicals';

export function chartFrom(req: HistoryRequest): string {
  const year = addYears(req.to, -1);
  return year < req.fetchFrom ? year : req.fetchFrom;
}

export function buildStockChart(
  data: HistoryData, index: readonly HistoryBar[] | null, req: HistoryRequest,
  opts: { symbol: string; name: string; decimals: number; nowSec: number; start: string },
): TurnStockChart | null {
  const to = windowEnd(req, data.meta, opts.nowSec);
  const bars = data.bars.filter((bar) => bar.date <= to && bar.close > 0).slice(-STOCK_CHART_MAX_BARS);
  if (bars.length < 2 || bars[bars.length - 1].date < req.from) return null;
  const kind = chartKind(opts.symbol);
  if (!kind) return null;
  const price = (value: number): number => Number(kind === 'taiwan' ? value.toFixed(4) : value.toPrecision(8));
  const counted = kind === 'taiwan' || kind === 'share';
  const lotShares = kind === 'taiwan' ? taiwanLotShares(opts.symbol) : 1;
  const market = new Map(index?.map((bar) => [bar.date, bar.close]));
  const rows = bars.map((bar): StockChartRow => {
    const close = kind === 'taiwan' ? price(bar.close) : bar.close;
    const open = price(bar.open ?? bar.close);
    return [
      dayNumber(bar.date), open,
      Math.max(price(bar.high ?? bar.close), open, close), Math.min(price(bar.low ?? bar.close), open, close), close,
      bar.volume === null || !counted ? null : Number((bar.volume / lotShares).toFixed(3)),
      market.has(bar.date) ? price(market.get(bar.date) ?? 0) : null,
    ];
  });
  const paid = (data.dividends ?? []).filter((one) => one.date > bars[0].date && one.date <= to);
  return {
    v: 1, s: opts.symbol, n: opts.name.slice(0, 80), d: Math.min(MAX_PRICE_DECIMALS, opts.decimals), f: opts.start,
    ...(data.intradayLast && bars[bars.length - 1] === data.bars[data.bars.length - 1] ? { x: 1 as const } : {}),
    b: rows,
    ...(paid.length > 0 ? { e: paid.map((one): [number, number] => [dayNumber(one.date), one.cash]) } : {}),
  };
}
