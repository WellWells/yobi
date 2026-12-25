import React, { useCallback, useContext, useId, useMemo } from 'react';
import { Box, Group, Table, Text, UnstyledButton, VisuallyHidden } from '@mantine/core';
import { useElementSize } from '@mantine/hooks';
import type { StockRange, TurnStockChart } from '../../../../shared/stockChart';
import { comparison, compareRanges, defaultCompareView, type CompareView } from '../../../../shared/stockCompare';
import { compareHeads, compareSummary, dateText, lineName, percentText, priceText, compareNotes } from '../../../../shared/stockChartLabels';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { useHandheld } from '../../hooks/useHandheld';
import { useChartStore } from '../../store/chartStore';
import { useSystemTextScale } from '../../styles/systemTextScale';
import { MarkdownLabelsContext } from '../../utils/markdownConfig';
import { AppSegmentedControl } from '../AppSegmentedControl';
import { ComparePlot } from './ComparePlot';
import { comparePlotLayout, lineStyle } from './comparePlotLayout';
import { PlotReader } from './PlotReader';
import styles from './StockChartCard.module.css';

const AXIS_FONT = 12;
const PAGE_DAYS = 20;
const FOUR_COLUMNS = 400;

export const CompareCard = React.memo<{ charts: TurnStockChart[]; viewKey: string; t: (key: string) => string }>(({ charts, viewKey, t }) => {
  const labels = useContext(MarkdownLabelsContext)?.stockChart;
  const kept = useChartStore((s) => s.compare[viewKey]);
  const setView = useChartStore((s) => s.setCompare);
  const view = useMemo(() => kept ?? defaultCompareView(charts), [kept, charts]);
  const patch = useCallback((change: Partial<CompareView>): void => setView(viewKey, { ...view, ...change }), [setView, viewKey, view]);
  const handheld = useHandheld();
  const scale = useSystemTextScale();
  const { ref, width } = useElementSize();
  const ids = useId();

  const compared = useMemo(() => comparison(charts, view.range), [charts, view.range]);
  const height = handheld ? 260 : 300;
  const layout = useMemo(() => (labels && width > 0 ? comparePlotLayout({
    comparison: compared, hidden: view.hidden, nameOf: (line) => lineName(line, charts, labels), width, height, fontSize: scale * AXIS_FONT,
  }) : null), [labels, compared, view.hidden, charts, width, height, scale]);
  if (!labels) return null;

  const { days, lines } = compared;
  const drawn = lines.filter((line) => !view.hidden.includes(line.id));
  const tight = width > 0 && width < FOUR_COLUMNS * scale;
  const heads = compareHeads(compared, labels);
  const decimals = (slot: number | null): number => (slot === null ? 2 : charts[slot].d);

  return (
    <Box className={styles.card} data-stock-chart="compare">
      <Group gap="4px 12px" align="baseline" wrap="wrap" className={styles.numbers}>
        <Text component="span" fz="var(--font-size-md)" fw={700} c="var(--text-primary)">{labels.compare.title}</Text>
        <Text component="span" fz="var(--font-size-sm)" c="var(--text-muted)">{`${dateText(days[0])} – ${dateText(days[days.length - 1])}`}</Text>
      </Group>
      <Box mt={10} mb={8}>
        <VisuallyHidden id={`${ids}-range`}>{t('stockChart.range.label')}</VisuallyHidden>
        <AppSegmentedControl
          value={view.range}
          options={compareRanges(charts).map((range) => ({ value: range, label: labels.ranges[range] }))}
          onChange={(range) => patch({ range: range as StockRange })}
          fullWidth={handheld}
          size="xs"
          quiet
          aria-labelledby={`${ids}-range`}
        />
      </Box>

      <PlotReader
        count={days.length}
        page={PAGE_DAYS}
        width={width}
        minHeight={height}
        label={`${compareSummary(compared, charts, labels)} ${t('chart.keys')}`}
        headOf={(i) => dateText(days[i])}
        rowsOf={(i) => drawn.flatMap((line) => {
          const value = line.values[i];
          return value === null ? [] : [{ label: lineName(line, charts, labels), value: percentText(value), line: lineStyle(line) }];
        })}
        layout={layout}
        plotRef={ref}
      >
        {(hover) => layout && (
          <ComparePlot layout={layout} hover={hover} dots={hover === null ? [] : drawn.map((line) => line.values[hover]).filter((value) => value !== null)} summary="" />
        )}
      </PlotReader>

      <Table fz="var(--font-size-sm)" mt={6} className={styles.numbers} horizontalSpacing={4} verticalSpacing={2}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>
              {labels.compare.name}
              {tight && <Text fz="inherit" c="var(--text-muted)">{heads.join(' → ')}</Text>}
            </Table.Th>
            {!tight && heads.map((head) => <Table.Th key={head} ta="right">{head}</Table.Th>)}
            <Table.Th ta="right">{labels.compare.change}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {lines.map((line) => {
            const off = view.hidden.includes(line.id);
            const [from, to] = [line.from, line.to].map((price) => priceText(price, decimals(line.slot)));
            return (
              <Table.Tr key={line.id}>
                <Table.Td>
                  <UnstyledButton
                    className={styles.toggle}
                    aria-pressed={!off}
                    onClick={() => patch({ hidden: off ? view.hidden.filter((id) => id !== line.id) : [...view.hidden, line.id] })}
                  >
                    <span className="stock-key" data-line={lineStyle(line)} />
                    {lineName(line, charts, labels)}
                  </UnstyledButton>
                  {tight && <Text fz="inherit" c="var(--text-muted)">{`${from} → ${to}`}</Text>}
                </Table.Td>
                {!tight && <Table.Td ta="right">{from}</Table.Td>}
                {!tight && <Table.Td ta="right">{to}</Table.Td>}
                <Table.Td ta="right">
                  <Text component="span" fz="inherit" fw={600} c="var(--text-primary)">{percentText(line.changePct)}</Text>
                  {line.withDividendsPct !== null && <Text fz="inherit" c="var(--text-muted)">{fillTemplate(labels.withDividends, { pct: percentText(line.withDividendsPct) })}</Text>}
                </Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
      {compareNotes(compared, charts, labels).map((note) => <Text key={note} fz="var(--font-size-sm)" c="var(--text-muted)" mt={4}>{note}</Text>)}
    </Box>
  );
});
CompareCard.displayName = 'CompareCard';

