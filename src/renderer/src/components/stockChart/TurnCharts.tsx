import React, { useContext, useId } from 'react';
import { Box, VisuallyHidden } from '@mantine/core';
import { stockChartsOf, type TurnStockChart } from '../../../../shared/stockChart';
import { defaultCompareView } from '../../../../shared/stockCompare';
import { shortName } from '../../../../shared/stockChartLabels';
import { weatherChartsOf } from '../../../../shared/weatherChart';
import { useHandheld } from '../../hooks/useHandheld';
import { compareKey, stockChartKey, useChartStore } from '../../store/chartStore';
import { MarkdownLabelsContext } from '../../utils/markdownConfig';
import { AppSegmentedControl } from '../AppSegmentedControl';
import { CompareCard } from './CompareCard';
import { StockChartCard } from './StockChartCard';
import { WeatherCard } from './WeatherCard';

interface TurnChartsProps {
  meta: { sc?: unknown; wc?: unknown; t?: string };
  onAsk?: (question: string) => void;
  t: (key: string) => string;
}

function StockSet({ charts, answeredAt, onAsk, t }: { charts: TurnStockChart[]; answeredAt?: string } & Pick<TurnChartsProps, 'onAsk' | 't'>): React.ReactElement | null {
  const labels = useContext(MarkdownLabelsContext)?.stockChart;
  const key = compareKey(answeredAt);
  const kept = useChartStore((s) => s.compare[key]);
  const setView = useChartStore((s) => s.setCompare);
  const handheld = useHandheld();
  const id = useId();
  if (!labels) return null;
  const view = kept ?? defaultCompareView(charts);
  const alone = charts.find((chart) => chart.s === view.alone);
  return (
    <>
      <Box mb={8}>
        <VisuallyHidden id={id}>{t('stockChart.compare.pages')}</VisuallyHidden>
        <AppSegmentedControl
          value={view.alone}
          options={[{ value: '', label: t('stockChart.compare.tab') }, ...charts.map((chart) => ({ value: chart.s, label: shortName(chart) }))]}
          onChange={(symbol) => setView(key, { ...view, alone: symbol })}
          fullWidth={handheld}
          size="xs"
          quiet
          aria-labelledby={id}
        />
      </Box>
      {alone
        ? <StockChartCard key={alone.s} chart={alone} viewKey={stockChartKey(answeredAt, alone)} onAsk={onAsk} t={t} />
        : <CompareCard charts={charts} viewKey={key} t={t} />}
    </>
  );
}

export const TurnCharts = React.memo<TurnChartsProps>(({ meta, onAsk, t }) => {
  const stocks = stockChartsOf(meta);
  return (
    <>
      {stocks.length > 1 && <StockSet charts={stocks} answeredAt={meta.t} onAsk={onAsk} t={t} />}
      {stocks.length === 1 && <StockChartCard chart={stocks[0]} viewKey={stockChartKey(meta.t, stocks[0])} onAsk={onAsk} t={t} />}
      {weatherChartsOf(meta).map((chart) => <WeatherCard key={chart.n} chart={chart} t={t} />)}
    </>
  );
});
TurnCharts.displayName = 'TurnCharts';
