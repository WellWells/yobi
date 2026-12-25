import React, { useMemo } from 'react';
import { showsChance } from '../../../../shared/weatherChart';
import { rainCaption, sourceText, weatherSummary, type WeatherChartLabels } from '../../../../shared/weatherChartLabels';
import type { CaptureWeatherChart } from '../../../../shared/turnCharts';
import { WeatherFace } from '../stockChart/WeatherFace';
import { WeatherPlot } from '../stockChart/WeatherPlot';
import { weatherPlotLayout } from '../stockChart/weatherPlotLayout';
import { PRINT } from './StockPrint';
import './stockPrint.css';

export function WeatherPrint({ item: { weather: chart }, width, labels, tone }: {
  item: CaptureWeatherChart;
  width: number;
  labels: WeatherChartLabels;
  tone: 'light' | 'dark';
}): React.ReactElement {
  const layout = useMemo(() => weatherPlotLayout({ chart, width: Math.max(PRINT.minWidth, width), height: 230, fontSize: PRINT.fontSize }), [chart, width]);
  return (
    <div className="stock-card">
      <WeatherFace chart={chart} labels={labels} tone={tone} />
      <WeatherPlot layout={layout} warmLabel={`${labels.temperature} (${chart.u})`} rainLabel={showsChance(chart) ? labels.chance : rainCaption(chart, labels)} summary={weatherSummary(chart, labels)} tone={tone} />
      <div className="stock-card-row stock-card-muted">{sourceText(chart, labels)}</div>
    </div>
  );
}
