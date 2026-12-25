import React, { useContext, useMemo } from 'react';
import { Box, Text } from '@mantine/core';
import { useElementSize } from '@mantine/hooks';
import { dayText } from '../../../../shared/stockChart';
import { showsChance, type TurnWeatherChart } from '../../../../shared/weatherChart';
import { chanceText, degrees, hourText, monthDay, rainCaption, rainText, sourceText, weatherSummary } from '../../../../shared/weatherChartLabels';
import { skyOf } from '../../../../shared/weatherCodes';
import { useHandheld } from '../../hooks/useHandheld';
import { useSystemTextScale } from '../../styles/systemTextScale';
import { MarkdownLabelsContext } from '../../utils/markdownConfig';
import { PlotReader, type ReadoutRow } from './PlotReader';
import { WeatherFace } from './WeatherFace';
import { WeatherPlot } from './WeatherPlot';
import { weatherPlotLayout } from './weatherPlotLayout';
import styles from './StockChartCard.module.css';

const AXIS_FONT = 12;

export const WeatherCard = React.memo<{ chart: TurnWeatherChart; t: (key: string) => string }>(({ chart, t }) => {
  const labels = useContext(MarkdownLabelsContext)?.weatherChart;
  const handheld = useHandheld();
  const scale = useSystemTextScale();
  const { ref, width } = useElementSize();
  const height = handheld ? 200 : 220;
  const layout = useMemo(() => (width > 0 ? weatherPlotLayout({ chart, width, height, fontSize: scale * AXIS_FONT }) : null), [chart, width, height, scale]);
  if (!labels) return null;

  const rowsOf = (i: number): ReadoutRow[] => {
    const [, , temp, chance, amount, code = null] = chart.h[i];
    const sky = skyOf(code);
    return [
      { label: labels.temperature, value: `${degrees(temp)}${sky ? ` ${labels.sky[sky]}` : ''}`, line: 'temperature' },
      ...(chance === null ? [] : [{ label: labels.chance, value: chanceText(chance), line: 'rain' }]),
      ...(amount === null ? [] : [{ label: rainCaption(chart, labels), value: rainText(amount, chart), ...(chance === null ? { line: 'rain' } : {}) }]),
    ];
  };

  return (
    <Box className={styles.card} data-weather-chart>
      <WeatherFace chart={chart} labels={labels} />
      <PlotReader
        count={chart.h.length}
        page={24}
        width={width}
        minHeight={height}
        label={`${weatherSummary(chart, labels)} ${t('chart.keys')}`}
        headOf={(i) => `${monthDay(dayText(chart.h[i][0]))} ${hourText(chart.h[i][1])}`}
        rowsOf={rowsOf}
        layout={layout}
        plotRef={ref}
      >
        {(hover) => layout && (
          <WeatherPlot
            layout={layout}
            warmLabel={`${labels.temperature} (${chart.u})`}
            rainLabel={showsChance(chart) ? labels.chance : rainCaption(chart, labels)}
            hover={hover}
            hoverAt={hover === null ? null : chart.h[hover]?.[2] ?? null}
            summary=""
          />
        )}
      </PlotReader>
      <Text fz="var(--font-size-sm)" c="var(--text-muted)" mt={6}>{sourceText(chart, labels)}</Text>
    </Box>
  );
});
WeatherCard.displayName = 'WeatherCard';
