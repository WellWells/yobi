import { defaultStockView, readStockChart, readStockView, STOCK_CHARTS_PER_TURN, type StockChartView, type TurnStockChart } from './stockChart';
import { defaultCompareView, readCompareView, type CompareView } from './stockCompare';
import { readWeatherChart, WEATHER_CHARTS_PER_TURN, type TurnWeatherChart } from './weatherChart';
import { firstShown, readShownWidget, WIDGETS_PER_TURN, type ShownWidget, type TurnWidget } from './widgets/turnWidgets';

export interface CaptureStockChart { chart: TurnStockChart; view: StockChartView }
export interface CaptureCompareChart { compare: TurnStockChart[]; view: CompareView }
export interface CaptureWeatherChart { weather: TurnWeatherChart }
export type CaptureChart = CaptureStockChart | CaptureCompareChart | CaptureWeatherChart | ShownWidget;

export function carriesCharts(turns: readonly { charts?: readonly CaptureChart[] }[] | undefined): boolean {
  return turns?.some((turn) => (turn.charts?.length ?? 0) > 0) ?? false;
}

export function chartsAsFirstShown(stocks: readonly TurnStockChart[], weather: readonly TurnWeatherChart[], widgets: readonly TurnWidget[]): { charts?: CaptureChart[] } {
  const charts: CaptureChart[] = [
    ...(stocks.length > 1 ? [{ compare: [...stocks], view: defaultCompareView(stocks) }] : stocks.map((chart) => ({ chart, view: defaultStockView(chart) }))),
    ...weather.map((one) => ({ weather: one })),
    ...widgets.map(firstShown),
  ];
  return charts.length > 0 ? { charts } : {};
}

export function readCaptureCharts(raw: unknown): CaptureChart[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, STOCK_CHARTS_PER_TURN + WEATHER_CHARTS_PER_TURN + WIDGETS_PER_TURN).flatMap((one): CaptureChart[] => {
    if (!one || typeof one !== 'object') return [];
    const { chart, compare, weather, widget, view } = one as Record<string, unknown>;
    if (widget !== undefined) {
      const shown = readShownWidget(widget, view);
      return shown ? [shown] : [];
    }
    if (Array.isArray(compare)) {
      const charts = compare.slice(0, STOCK_CHARTS_PER_TURN).map(readStockChart).filter((read) => read !== null);
      return charts.length > 1 ? [{ compare: charts, view: readCompareView(view, charts) }] : [];
    }
    const hours = weather === undefined ? null : readWeatherChart(weather);
    if (hours) return [{ weather: hours }];
    const read = readStockChart(chart);
    return read ? [{ chart: read, view: readStockView(view, read) }] : [];
  });
}
