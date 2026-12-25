import React from 'react';
import { leader, type ComparePlotLayout } from './comparePlotLayout';
import './stockChart.css';

export function ComparePlot({ layout, hover = null, dots = [], summary, tone }: {
  layout: ComparePlotLayout;
  hover?: number | null;
  dots?: readonly number[];
  summary: string;
  tone?: 'light' | 'dark';
}): React.ReactElement {
  const { left, right, top, bottom, fontSize, height } = layout;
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
      {layout.ticks.map((tick) => (
        <React.Fragment key={tick.label}>
          <path className="stock-grid" d={`M${left} ${tick.at}H${right}`} />
          <text className="stock-tick" x={left - 6} y={tick.at + shift} textAnchor="end">{tick.label}</text>
        </React.Fragment>
      ))}
      <path className="stock-zero" d={`M${left} ${layout.zero}H${right}`} />
      <path className="stock-axis" d={`M${left} ${bottom}H${right}`} />
      {layout.dateTicks.map((tick) => (
        <text key={tick.at} className="stock-tick" x={tick.at} y={height - shift} textAnchor="middle">{tick.label}</text>
      ))}
      {layout.paths.map((line) => <path key={line.id} className={`stock-line stock-line-${line.style}`} d={line.d} />)}
      {layout.ends.map((end) => (
        <React.Fragment key={end.id}>
          <path className={`stock-line stock-line-${end.style}`} d={leader(layout, end)} />
          <text className="stock-end" x={right + 14} y={end.y + shift}>{end.text}</text>
        </React.Fragment>
      ))}
      {hover !== null && (
        <>
          <path className="stock-cross" d={`M${layout.x(hover)} ${top}V${bottom}`} />
          {dots.map((pct, i) => <circle key={i} className="stock-dot" cx={layout.x(hover)} cy={layout.y(pct)} r={4} />)}
        </>
      )}
    </svg>
  );
}
