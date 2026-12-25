import React from 'react';
import type { WeatherPlotLayout } from './weatherPlotLayout';
import './stockChart.css';

export function WeatherPlot({ layout, warmLabel, rainLabel, hover = null, hoverAt = null, summary, tone }: {
  layout: WeatherPlotLayout;
  warmLabel: string;
  rainLabel: string;
  hover?: number | null;
  hoverAt?: number | null;
  summary: string;
  tone?: 'light' | 'dark';
}): React.ReactElement {
  const { left, right, warm, rain, fontSize, height } = layout;
  const shift = fontSize * 0.35;
  return (
    <svg
      className="stock-plot"
      viewBox={`0 0 ${layout.width} ${height}`}
      width="100%"
      fontSize={fontSize}
      data-tone={tone}
      role="img"
      aria-label={summary || undefined}
      aria-hidden={summary ? undefined : true}
    >
      {[...layout.warmTicks, ...layout.rainTicks].map((tick, i) => (
        <React.Fragment key={i}>
          <path className="stock-grid" d={`M${left} ${tick.at}H${right}`} />
          <text className="stock-tick" x={right + 6} y={tick.at + shift}>{tick.label}</text>
        </React.Fragment>
      ))}
      <path className="stock-axis" d={`M${left} ${rain.bottom}H${right}`} />
      {layout.dayLines.map((at) => <path key={at} className="stock-axis" d={`M${at} ${warm.top}V${rain.bottom}`} />)}
      <path className="weather-rain" d={layout.bars} />
      <path className="weather-line" d={layout.line} />
      {layout.notes.map((note, i) => <text key={i} className="stock-end" x={note.x} y={note.y} textAnchor="middle">{note.text}</text>)}
      <text className="stock-tick" x={left} y={fontSize}>{warmLabel}</text>
      <text className="stock-tick" x={left} y={rain.top - 6}>{rainLabel}</text>
      {layout.dateTicks.map((tick) => (
        <text key={tick.at} className="stock-tick" x={tick.at} y={height - shift} textAnchor="middle">{tick.label}</text>
      ))}
      {hover !== null && (
        <>
          <path className="stock-cross" d={`M${layout.x(hover)} ${warm.top}V${rain.bottom}`} />
          {hoverAt !== null && <circle className="stock-dot" cx={layout.x(hover)} cy={layout.y(hoverAt)} r={4} />}
        </>
      )}
    </svg>
  );
}
