import React, { useMemo } from 'react';
import {
  daysInRange, pickedMove, shownDays, stockChartName, stockDays, stockMove, zoomedSpan, type StockMove,
} from '../../../../shared/stockChart';
import type { CaptureStockChart } from '../../../../shared/turnCharts';
import { cashText, chartSummary, dateText, moveNotes, moveText, priceLineName, priceText, shownLines, sourceText, volumeCaption, type StockChartLabels } from '../../../../shared/stockChartLabels';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { StockPlot } from '../stockChart/StockPlot';
import { stockPlotLayout } from '../stockChart/stockPlotLayout';
import './stockPrint.css';

export const PRINT = { height: 340, fontSize: 13, minWidth: 260 } as const;

function Move({ move, text, notes, tone }: { move: StockMove; text: string; notes: string[]; tone: 'light' | 'dark' }): React.ReactElement {
  return (
    <>
      <span>
        {move.change !== 0 && <span className="stock-key" data-move={move.change > 0 ? 'up' : 'down'} data-tone={tone} aria-hidden>{move.change > 0 ? '▲' : '▼'}</span>}
        {` ${text}`}
      </span>
      {notes.map((note) => <span key={note}>{note}</span>)}
    </>
  );
}

export function StockPrint({ item: { chart, view }, width, labels, tone }: {
  item: CaptureStockChart;
  width: number;
  labels: StockChartLabels;
  tone: 'light' | 'dark';
}): React.ReactElement {
  const days = useMemo(() => stockDays(chart), [chart]);
  const shown = useMemo(() => shownDays(chart, days, view), [chart, days, view]);
  const layout = useMemo(() => stockPlotLayout({
    chart, shown, view, width: Math.max(PRINT.minWidth, width), height: PRINT.height, fontSize: PRINT.fontSize,
    volumeText: volumeCaption(chart, labels),
    dividendText: (cash) => fillTemplate(labels.exDividend, { cash: cashText(cash) }),
    busyText: (times) => fillTemplate(labels.busy, { n: times.toFixed(1) }),
  }), [chart, shown, view, width, labels]);
  const last = shown[shown.length - 1];
  const latest = days[days.length - 1];
  const whole = stockMove(chart, shown[0], last);
  const ranged = daysInRange(chart, days, view.range);
  const { from } = zoomedSpan(ranged, view.zoom);
  const picked = pickedMove(chart, ranged, view);
  const positions = view.picked.map((date) => ranged.findIndex((day) => day.date === date)).filter((index) => index >= 0).map((index) => index - from);

  return (
    <div className="stock-card">
      <div className="stock-card-head">
        <span className="stock-card-name">{stockChartName(chart)}</span>
        <span className="stock-card-price">{priceText(latest.close, chart.d)}</span>
        {last !== latest && <span className="stock-card-muted">{dateText(latest.date)}</span>}
      </div>
      <div className="stock-card-row">
        <span className="stock-card-muted">{`${dateText(shown[0].date)} – ${dateText(last.date)}`}</span>
        <Move move={whole} text={moveText(whole, chart)} notes={moveNotes(whole, labels)} tone={tone} />
      </div>
      <StockPlot layout={layout} shown={shown} volumeLabel={volumeCaption(chart, labels)} picked={positions} summary={chartSummary(chart, whole, labels)} tone={tone} />
      <div className="stock-card-row">
        {view.style === 'line' && <span className="stock-card-legend"><span className="stock-key" data-line="close" data-tone={tone} />{priceLineName(chart, labels)}</span>}
        {shownLines(view, shown).map((line) => (
          <span key={line} className="stock-card-legend"><span className="stock-key" data-line={line} data-tone={tone} />{labels.lines[line]}</span>
        ))}
        {layout.weekly && <span className="stock-card-muted">{labels.weekly}</span>}
      </div>
      {picked && (
        <div className="stock-card-row stock-card-picked">
          <span className="stock-card-muted">{`${dateText(picked.from.date)} → ${dateText(picked.to.date)}`}</span>
          <span>{`${priceText(picked.from.close, chart.d)} → ${priceText(picked.to.close, chart.d)}`}</span>
          <Move move={picked} text={moveText(picked, chart)} notes={moveNotes(picked, labels)} tone={tone} />
        </div>
      )}
      <div className="stock-card-row stock-card-muted">{sourceText(chart, latest, labels)}</div>
    </div>
  );
}
