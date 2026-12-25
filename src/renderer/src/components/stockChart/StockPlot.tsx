import React from 'react';
import type { StockDay } from '../../../../shared/stockChart';
import { pickedFlags, textWidth, type StockPlotLayout } from './stockPlotLayout';
import './stockChart.css';

const Marks = React.memo<{ layout: StockPlotLayout; volumeLabel: string }>(({ layout, volumeLabel }) => {
  const { left, right, price, volume, paths, fontSize, last } = layout;
  const shift = fontSize * 0.35;
  return (
    <>
      {layout.priceTicks.map((tick) => <path key={tick.label} className="stock-grid" d={`M${left} ${tick.at}H${right}`} />)}
      {layout.volumeTick && <path className="stock-grid" d={`M${left} ${layout.volumeTick.at}H${right}`} />}
      {volume && <path className="stock-axis" d={`M${left} ${volume.bottom}H${right}`} />}
      {!volume && <path className="stock-axis" d={`M${left} ${price.bottom}H${right}`} />}

      <path className="stock-bar stock-up" d={paths.volumeUp} />
      <path className="stock-bar stock-down" d={paths.volumeDown} />
      <path className="stock-up-fill" d={paths.busyUp} />
      <path className="stock-down-fill" d={paths.busyDown} />

      <path className="stock-up-line" d={paths.wicksUp} />
      <path className="stock-down-line" d={paths.wicksDown} />
      <path className={layout.hollow ? 'stock-up-hollow' : 'stock-up-fill'} d={paths.bodiesUp} />
      <path className="stock-down-fill" d={paths.bodiesDown} />
      {paths.lines.map(({ line, d }) => <path key={line} className={`stock-line stock-line-${line}`} d={d} />)}
      {paths.close && <path className="stock-line stock-line-close" d={paths.close} />}

      {layout.dividends.map((mark) => (
        <g key={mark.x}>
          <path className="stock-dividend" d={`M${mark.x} ${mark.y - 7}l4 7h-8z`} />
          {mark.labelX !== null && <text className="stock-note" x={mark.labelX} y={mark.y + fontSize * 1.1} textAnchor="middle">{mark.text}</text>}
        </g>
      ))}
      {layout.busy.map((mark) => mark.labelX !== null && (
        <text key={mark.x} className="stock-note" x={mark.labelX} y={mark.y - 4} textAnchor="middle">{mark.text}</text>
      ))}

      {layout.priceTicks.filter((tick) => !last || Math.abs(tick.at - last.at) > fontSize * 1.3).map((tick) => (
        <text key={tick.label} className="stock-tick" x={right + 6} y={tick.at + shift}>{tick.label}</text>
      ))}
      {layout.volumeTick && <text className="stock-tick" x={right + 6} y={layout.volumeTick.at + shift}>{layout.volumeTick.label}</text>}
      {volume && <text className="stock-tick" x={left} y={volume.top - 4}>{volumeLabel}</text>}
      {last && <rect className="stock-last" x={right + 2} y={last.at - fontSize * 0.75} width={layout.width - right - 3} height={fontSize * 1.5} rx={3} />}
      {last && <text className="stock-last-text" x={right + 6} y={last.at + shift}>{last.label}</text>}
    </>
  );
});
Marks.displayName = 'StockPlotMarks';

interface StockPlotProps {
  layout: StockPlotLayout;
  shown: readonly StockDay[];
  volumeLabel: string;
  picked: readonly number[];
  hover?: number | null;
  summary: string;
  tone?: 'light' | 'dark';
}

export function StockPlot({ layout, shown, volumeLabel, picked, hover = null, summary, tone }: StockPlotProps): React.ReactElement {
  const { x, y, price, volume, left, right, height, fontSize } = layout;
  const bottom = (volume ?? price).bottom;
  const [from, to] = picked.map((index) => Math.max(left, Math.min(right, x(index)))).sort((a, b) => a - b);
  const flags = pickedFlags(layout, shown, picked);
  const dateTicks = layout.dateTicks.filter((tick) => {
    const half = textWidth(tick.label, fontSize) / 2 + 2;
    return flags.every((flag) => tick.at + half < flag.left || tick.at - half > flag.left + flag.width);
  });
  return (
    <svg
      className="stock-plot"
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width="100%"
      fontSize={layout.fontSize}
      data-tone={tone}
      role="img"
      aria-label={summary || undefined}
      aria-hidden={summary ? undefined : true}
    >
      {from !== undefined && to !== undefined && (
        <rect className="stock-span" x={from} y={price.top} width={to - from} height={bottom - price.top} />
      )}
      <Marks layout={layout} volumeLabel={volumeLabel} />
      {dateTicks.map((tick) => (
        <text key={tick.at} className="stock-tick" x={tick.at} y={height - fontSize * 0.35} textAnchor="middle">{tick.label}</text>
      ))}
      {picked.map((index) => shown[index] && (
        <g key={index}>
          <path className="stock-picked" d={`M${x(index)} ${price.top}V${height - fontSize * 1.5}`} />
          <circle className="stock-dot" cx={x(index)} cy={y(shown[index].close)} r={4.5} />
        </g>
      ))}
      {flags.map((flag) => (
        <g key={flag.x}>
          <rect className="stock-last" x={flag.left} y={height - fontSize * 1.5} width={flag.width} height={fontSize * 1.5} rx={3} />
          <text className="stock-last-text" x={flag.left + flag.width / 2} y={height - fontSize * 0.4} textAnchor="middle">{flag.text}</text>
        </g>
      ))}
      {hover !== null && shown[hover] && (
        <>
          <path className="stock-cross" d={`M${x(hover)} ${price.top}V${bottom}`} />
          <circle className="stock-dot" cx={x(hover)} cy={y(shown[hover].close)} r={4} />
        </>
      )}
    </svg>
  );
}
