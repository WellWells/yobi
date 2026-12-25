import { fillTemplate } from './fillTemplate';
import { chartKind, codeOf, stockChartName, type StockChartView, type StockDay, type StockLine, type StockMove, type StockRange, type TurnStockChart } from './stockChart';
import { carriesCloses, compareEnd, type CompareLine, type Comparison } from './stockCompare';

export interface StockChartLabels {
  lines: Record<StockLine, string>;
  ranges: Record<StockRange, string>;
  close: string;
  rate: string;
  volume: string;
  volumeShares: string;
  exDividend: string;
  busy: string;
  weekly: string;
  withDividends: string;
  indexMove: string;
  beat: string;
  trailed: string;
  level: string;
  source: string;
  intraday: string;
  summary: string;
  compare: {
    title: string;
    index: string;
    name: string;
    closeOn: string;
    change: string;
    ownCurrency: string;
    carried: string;
    more: string;
  };
}

export function buildStockChartLabels(t: (key: string) => string): StockChartLabels {
  return {
    lines: { ma20: t('stockChart.line.ma20'), ma60: t('stockChart.line.ma60'), index: t('stockChart.line.index') },
    ranges: {
      asked: t('stockChart.range.asked'), '1m': t('stockChart.range.1m'), '3m': t('stockChart.range.3m'),
      '6m': t('stockChart.range.6m'), '1y': t('stockChart.range.1y'),
    },
    close: t('stockChart.line.close'),
    rate: t('stockChart.line.rate'),
    volume: t('stockChart.volume'),
    volumeShares: t('stockChart.volumeShares'),
    exDividend: t('stockChart.exDividend'),
    busy: t('stockChart.busy'),
    weekly: t('stockChart.weekly'),
    withDividends: t('stockChart.withDividends'),
    indexMove: t('stockChart.indexMove'),
    beat: t('stockChart.beat'),
    trailed: t('stockChart.trailed'),
    level: t('stockChart.level'),
    source: t('stockChart.source'),
    intraday: t('stockChart.intraday'),
    summary: t('stockChart.summary'),
    compare: {
      title: t('stockChart.compare.title'), index: t('stockChart.index'), name: t('stockChart.compare.name'),
      closeOn: t('stockChart.compare.start'), change: t('stockChart.change'),
      ownCurrency: t('stockChart.compare.ownCurrency'), carried: t('stockChart.compare.carried'), more: t('stockChart.compare.more'),
    },
  };
}

const grouped = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

const priceFormats = new Map<number, Intl.NumberFormat>();
export function priceText(value: number, decimals: number): string {
  let format = priceFormats.get(decimals);
  if (!format) priceFormats.set(decimals, format = new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
  return format.format(value);
}
export function signedText(value: number, decimals: number): string {
  const size = priceText(Math.abs(value), decimals);
  return value > 0 ? `+${size}` : value < 0 ? `−${size}` : size;
}
export const percentText = (value: number): string => `${signedText(value, 2)}%`;
export const cashText = (cash: number): string => String(Number(cash.toFixed(4)));
export const dateText = (ymd: string): string => ymd.replaceAll('-', '/');
export const lotsText = (lots: number): string => (lots > 0 && lots < 100 ? String(Number(lots.toFixed(1))) : grouped.format(lots));

const inLots = (chart: TurnStockChart): boolean => chartKind(chart.s) === 'taiwan';
export const volumeCaption = (chart: TurnStockChart, labels: StockChartLabels): string => (inLots(chart) ? labels.volume : labels.volumeShares);
export function volumeText(chart: TurnStockChart, volume: number): string {
  if (inLots(chart)) return lotsText(volume);
  const millions = volume / 1_000_000;
  return millions > 0 && millions < 1 ? String(Number(millions.toPrecision(2))) : lotsText(millions);
}

const SHORT_NAME = 12;
export function shortName(chart: TurnStockChart): string {
  const kind = chartKind(chart.s);
  const name = chart.n && (kind === 'index' || (kind === 'taiwan' && chart.n.length <= 8)) ? chart.n : codeOf(chart);
  return name.length > SHORT_NAME ? `${name.slice(0, SHORT_NAME - 1)}…` : name;
}

export function moveText(move: StockMove, chart: TurnStockChart): string {
  return `${signedText(move.change, chart.d)} (${percentText(move.changePct)})`;
}

export function indexMoveText(move: StockMove): string {
  const days = move.indexDays?.map((day) => dateText(day).slice(5)).join('–');
  return `${percentText(move.indexPct ?? 0)}${days ? ` (${days})` : ''}`;
}

export function moveNotes(move: StockMove, labels: StockChartLabels): string[] {
  const notes: string[] = [];
  if (move.withDividendsPct !== null) notes.push(fillTemplate(labels.withDividends, { pct: percentText(move.withDividendsPct) }));
  if (move.indexPct === null || move.gap === null) return notes;
  notes.push(fillTemplate(labels.indexMove, { pct: indexMoveText(move) }));
  notes.push(move.gap === 0 ? labels.level : fillTemplate(move.gap > 0 ? labels.beat : labels.trailed, { n: Math.abs(move.gap).toFixed(2) }));
  return notes;
}

export function sourceText(chart: TurnStockChart, last: StockDay, labels: StockChartLabels): string {
  return fillTemplate(labels.source, { date: `${dateText(last.date)}${chart.x ? ` ${labels.intraday}` : ''}` });
}

export function chartSummary(chart: TurnStockChart, move: StockMove, labels: StockChartLabels): string {
  return fillTemplate(labels.summary, {
    name: stockChartName(chart), from: dateText(move.from.date), to: dateText(move.to.date), change: percentText(move.changePct),
  });
}

export const lineName = (line: CompareLine, charts: readonly TurnStockChart[], labels: StockChartLabels): string => (line.slot === null ? labels.compare.index : shortName(charts[line.slot]));

export function compareSummary({ days, lines }: Comparison, charts: readonly TurnStockChart[], labels: StockChartLabels): string {
  const moves = lines.map((line) => `${lineName(line, charts, labels)} ${percentText(line.changePct)}`).join(', ');
  return `${labels.compare.title}, ${dateText(days[0])} – ${dateText(days[days.length - 1])}: ${moves}.`;
}

export const compareHeads = ({ days }: Comparison, labels: StockChartLabels): [string, string] => [days[0], days[days.length - 1]]
  .map((day) => fillTemplate(labels.compare.closeOn, { date: dateText(day).slice(5) })) as [string, string];

export function compareNotes(compared: Comparison, charts: readonly TurnStockChart[], labels: StockChartLabels): string[] {
  const priced = new Set(charts.map((chart) => chartKind(chart.s)).filter((kind) => kind === 'taiwan' || kind === 'share'));
  return [
    ...(priced.size > 1 ? [labels.compare.ownCurrency] : []),
    ...(carriesCloses(compared) ? [labels.compare.carried] : []),
    ...(charts[0].m ? [fillTemplate(labels.compare.more, { n: String(charts[0].m) })] : []),
    fillTemplate(labels.source, { date: `${dateText(compareEnd(charts))}${charts.some((chart) => chart.x) ? ` ${labels.intraday}` : ''}` }),
  ];
}

export const priceLineName = (chart: TurnStockChart, labels: StockChartLabels): string => (chartKind(chart.s) === 'currency' ? labels.rate : labels.close);

export function shownLines(view: StockChartView, shown: readonly StockDay[]): StockLine[] {
  return (['ma20', 'ma60', 'index'] as const).filter((line) => !view.hidden.includes(line) && shown.some((day) => day[line] !== null));
}
