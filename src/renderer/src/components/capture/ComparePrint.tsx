import React, { useMemo } from 'react';
import { comparison } from '../../../../shared/stockCompare';
import { compareHeads, compareNotes, compareSummary, dateText, lineName, percentText, priceText, type StockChartLabels } from '../../../../shared/stockChartLabels';
import { fillTemplate } from '../../../../shared/fillTemplate';
import type { CaptureCompareChart } from '../../../../shared/turnCharts';
import { ComparePlot } from '../stockChart/ComparePlot';
import { comparePlotLayout, lineStyle } from '../stockChart/comparePlotLayout';
import { PRINT } from './StockPrint';
import './stockPrint.css';

export function ComparePrint({ item: { compare: charts, view }, width, labels, tone }: {
  item: CaptureCompareChart;
  width: number;
  labels: StockChartLabels;
  tone: 'light' | 'dark';
}): React.ReactElement {
  const compared = useMemo(() => comparison(charts, view.range), [charts, view.range]);
  const layout = useMemo(() => comparePlotLayout({
    comparison: compared, hidden: view.hidden, nameOf: (line) => lineName(line, charts, labels), width: Math.max(PRINT.minWidth, width), height: PRINT.height, fontSize: PRINT.fontSize,
  }), [compared, view.hidden, charts, labels, width]);
  const { days, lines } = compared;
  return (
    <div className="stock-card">
      <div className="stock-card-head">
        <span className="stock-card-name">{labels.compare.title}</span>
        <span className="stock-card-muted">{`${dateText(days[0])} – ${dateText(days[days.length - 1])}`}</span>
      </div>
      <ComparePlot layout={layout} summary={compareSummary(compared, charts, labels)} tone={tone} />
      <table className="stock-card-table">
        <thead>
          <tr>
            <th>{labels.compare.name}</th>
            {compareHeads(compared, labels).map((head) => <th key={head}>{head}</th>)}
            <th>{labels.compare.change}</th>
          </tr>
        </thead>
        <tbody>
          {lines.filter((line) => !view.hidden.includes(line.id)).map((line) => {
            const decimals = line.slot === null ? 2 : charts[line.slot].d;
            return (
              <tr key={line.id}>
                <td><span className="stock-card-legend"><span className="stock-key" data-line={lineStyle(line)} data-tone={tone} />{lineName(line, charts, labels)}</span></td>
                <td>{priceText(line.from, decimals)}</td>
                <td>{priceText(line.to, decimals)}</td>
                <td>{`${percentText(line.changePct)}${line.withDividendsPct === null ? '' : ` (${fillTemplate(labels.withDividends, { pct: percentText(line.withDividendsPct) })})`}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {compareNotes(compared, charts, labels).map((note) => <div key={note} className="stock-card-row stock-card-muted">{note}</div>)}
    </div>
  );
}
