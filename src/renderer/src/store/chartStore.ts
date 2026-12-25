import { create } from 'zustand';
import { defaultStockView, stockChartsOf, type StockChartView, type TurnStockChart } from '../../../shared/stockChart';
import { defaultCompareView, type CompareView } from '../../../shared/stockCompare';
import type { CaptureChart } from '../../../shared/turnCharts';
import { weatherChartsOf } from '../../../shared/weatherChart';
import type { ShownWidget } from '../../../shared/widgets/turnWidgets';
import { useWidgetStore, widgetsShown } from './widgetStore';

export interface ChartViews {
  readonly stock: Readonly<Record<string, StockChartView>>;
  readonly compare: Readonly<Record<string, CompareView>>;
  readonly widgets: Readonly<Record<string, ShownWidget>>;
}

interface ChartState extends Pick<ChartViews, 'stock' | 'compare'> {
  setStock: (key: string, view: StockChartView) => void;
  setCompare: (key: string, view: CompareView) => void;
}

export const useChartStore = create<ChartState>((set) => ({
  stock: {},
  compare: {},
  setStock: (key, view) => set((state) => ({ stock: { ...state.stock, [key]: view } })),
  setCompare: (key, view) => set((state) => ({ compare: { ...state.compare, [key]: view } })),
}));

const keyOf = (answeredAt: string | undefined, what: string): string => `${answeredAt ?? ''}\u0000${what}`;
export const stockChartKey = (answeredAt: string | undefined, chart: TurnStockChart): string => keyOf(answeredAt, chart.s);
export const compareKey = (answeredAt: string | undefined): string => keyOf(answeredAt, '');

const viewsNow = (): ChartViews => ({ ...useChartStore.getState(), widgets: useWidgetStore.getState().shown });

export function chartsToCapture(meta: { sc?: unknown; wc?: unknown; wg?: unknown; t?: string }, views: ChartViews = viewsNow()): { charts?: CaptureChart[] } {
  const stocks = stockChartsOf(meta);
  const compare = stocks.length > 1 ? views.compare[compareKey(meta.t)] ?? defaultCompareView(stocks) : null;
  const alone = compare ? stocks.filter((chart) => chart.s === compare.alone) : stocks;
  const charts: CaptureChart[] = [
    ...(compare && alone.length === 0 ? [{ compare: stocks, view: compare }] : []),
    ...alone.map((chart) => ({ chart, view: views.stock[stockChartKey(meta.t, chart)] ?? defaultStockView(chart) })),
    ...weatherChartsOf(meta).map((weather) => ({ weather })),
    ...widgetsShown(meta, views.widgets),
  ];
  return charts.length > 0 ? { charts } : {};
}
