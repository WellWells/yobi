import React, { useCallback, useContext, useId, useMemo, useRef, useState } from 'react';
import { Box, Flex, Group, Stack, Table, Text, Tooltip, UnstyledButton, VisuallyHidden } from '@mantine/core';
import { useElementSize, useMergedRef } from '@mantine/hooks';
import {
  chartKind, daysInRange, defaultStockView, MIN_ZOOM_DAYS, onlyLine, pickedMove, stillOpen, stockChartName, stockDays, stockMove, stockRanges, withRange,
  withSpan, zoomedSpan, zoomSpan,
  type StockChartView, type StockDay, type StockLine, type StockMove, type StockRange, type TurnStockChart,
} from '../../../../shared/stockChart';
import { cashText, chartSummary, dateText, indexMoveText, moveNotes, moveText, percentText, priceLineName, priceText, sourceText, volumeCaption, volumeText } from '../../../../shared/stockChartLabels';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { useHandheld } from '../../hooks/useHandheld';
import { announce } from '../../store/announcerStore';
import { useChartStore } from '../../store/chartStore';
import { useSystemTextScale } from '../../styles/systemTextScale';
import { isComposingKey } from '../../utils/imeKeys';
import { isMac } from '../../utils/keyLabels';
import { MarkdownLabelsContext } from '../../utils/markdownConfig';
import { AppButton } from '../AppButton';
import { AppSegmentedControl } from '../AppSegmentedControl';
import { useWidgetZoom, type WidgetZoom } from '../widgets/widgetZoom';
import { StockPlot } from './StockPlot';
import { stockPlotLayout } from './stockPlotLayout';
import styles from './StockChartCard.module.css';

const DRAG_SLACK_PX = 6;
const PAGE_DAYS = 20;
const KEY_ZOOM = 1.5;
const DOUBLE_PRESS_MS = 500;
const HOLD_MS = 500;

type Translate = (key: string) => string;

function MoveLine({ move, chart, notes }: { move: StockMove; chart: TurnStockChart; notes: string[] }): React.ReactElement {
  return (
    <>
      <Text component="span" fz="var(--font-size-sm)" fw={600} c="var(--text-primary)">
        {move.change !== 0 && <span className="stock-key" data-move={move.change > 0 ? 'up' : 'down'} aria-hidden>{move.change > 0 ? '▲' : '▼'}</span>}
        {` ${moveText(move, chart)}`}
      </Text>
      {notes.map((note) => <Text key={note} component="span" fz="var(--font-size-sm)" c="var(--text-secondary)">{note}</Text>)}
    </>
  );
}

function dayRows(day: StockDay, chart: TurnStockChart, t: Translate, lines: readonly StockLine[]): { label: string; value: string; line?: StockLine }[] {
  const price = (value: number): string => priceText(value, chart.d);
  return [
    { label: t(stillOpen(chart, day) ? 'stockChart.latest' : 'stockChart.close'), value: day.changePct === null ? price(day.close) : `${price(day.close)} (${percentText(day.changePct)})` },
    ...(onlyLine(chart) ? [] : [
      { label: t('stockChart.open'), value: price(day.open) },
      { label: t('stockChart.high'), value: price(day.high) },
      { label: t('stockChart.low'), value: price(day.low) },
    ]),
    ...(day.lots === null ? [] : [{ label: t(volumeKey(chart)), value: volumeText(chart, day.lots) }]),
    ...lines.flatMap((line) => {
      const value = day[line];
      return value === null ? [] : [{ label: t(LINE_KEYS[line]), value: priceText(value, line === 'index' ? 2 : chart.d), line }];
    }),
  ];
}

const volumeKey = (chart: TurnStockChart): string => (chartKind(chart.s) === 'taiwan' ? 'stockChart.volume' : 'stockChart.volumeShares');

const LINE_KEYS: Record<StockLine, string> = {
  ma20: 'stockChart.line.ma20', ma60: 'stockChart.line.ma60', index: 'stockChart.index',
};

const DayTable = React.memo<{ chart: TurnStockChart; shown: readonly StockDay[]; t: Translate }>(({ chart, shown, t }) => {
  const price = (value: number): string => priceText(value, chart.d);
  const columns: { head: string; value: (day: StockDay) => string }[] = [
    ...(onlyLine(chart) ? [] : [
      { head: t('stockChart.open'), value: (day: StockDay) => price(day.open) },
      { head: t('stockChart.high'), value: (day: StockDay) => price(day.high) },
      { head: t('stockChart.low'), value: (day: StockDay) => price(day.low) },
    ]),
    { head: t('stockChart.close'), value: (day) => price(day.close) },
    { head: t('stockChart.change'), value: (day) => (day.changePct === null ? '–' : percentText(day.changePct)) },
    ...(shown.some((day) => day.lots !== null) ? [{ head: t(volumeKey(chart)), value: (day: StockDay) => (day.lots === null ? '–' : volumeText(chart, day.lots)) }] : []),
    ...(shown.some((day) => day.index !== null) ? [{ head: t('stockChart.index'), value: (day: StockDay) => (day.index === null ? '–' : priceText(day.index, 2)) }] : []),
  ];
  return (
    <Table.ScrollContainer minWidth={columns.length * 80} mah={280} mt={8} tabIndex={0} role="region" aria-label={t('stockChart.table')} data-own-swipe>
      <Table stickyHeader fz="var(--font-size-sm)" className={styles.numbers} horizontalSpacing={8} verticalSpacing={4}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t('stockChart.date')}</Table.Th>
            {columns.map(({ head }) => <Table.Th key={head} ta="right">{head}</Table.Th>)}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {[...shown].reverse().map((day) => (
            <Table.Tr key={day.date}>
              <Table.Td>{stillOpen(chart, day) ? `${dateText(day.date)} ${t('stockChart.intraday')}` : dateText(day.date)}</Table.Td>
              {columns.map(({ head, value }) => <Table.Td key={head} ta="right">{value(day)}</Table.Td>)}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
});
DayTable.displayName = 'DayTable';

function questionAbout(chart: TurnStockChart, move: StockMove, t: Translate): string {
  const values = { name: chart.s, from: move.from.date, to: stillOpen(chart, move.to) ? `${move.to.date} (${t('stockChart.intraday')})` : move.to.date, change: percentText(move.changePct) };
  return move.indexPct === null
    ? fillTemplate(t('stockChart.ask.question'), values)
    : fillTemplate(t('stockChart.ask.questionWithIndex'), { ...values, index: indexMoveText(move) });
}

interface StockChartCardProps {
  chart: TurnStockChart;
  viewKey: string;
  onAsk?: (question: string) => void;
  t: Translate;
}

const AXIS_FONT = 12;
const SIDE_BY_SIDE_MIN = 310;

export const StockChartCard = React.memo<StockChartCardProps>(({ chart, viewKey, onAsk, t }) => {
  const labels = useContext(MarkdownLabelsContext)?.stockChart;
  const kept = useChartStore((s) => s.stock[viewKey]);
  const setView = useChartStore((s) => s.setStock);
  const view = useMemo(() => kept ?? defaultStockView(chart), [kept, chart]);
  const patch = useCallback((change: Partial<StockChartView>): void => setView(viewKey, { ...view, ...change }), [setView, viewKey, view]);
  const handheld = useHandheld();
  const scale = useSystemTextScale();
  const { ref, width } = useElementSize();
  const plotRef = useRef<HTMLDivElement | null>(null);
  const plot = useMergedRef(ref, plotRef);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const press = useRef<{ id: number; x: number; at: number; index: number; moved: boolean } | null>(null);
  const cleared = useRef<{ x: number; at: number } | null>(null);
  const [tableOpen, setTableOpen] = useState(false);
  const ids = useId();

  const days = useMemo(() => stockDays(chart), [chart]);
  const ranged = useMemo(() => daysInRange(chart, days, view.range), [chart, days, view.range]);
  const span = useMemo(() => zoomedSpan(ranged, view.zoom), [ranged, view.zoom]);
  const shown = useMemo(() => ranged.slice(span.from, span.from + span.count), [ranged, span]);
  const layout = useMemo(() => (labels && width > 0 ? stockPlotLayout({
    chart, shown, view, width, height: handheld ? 280 : 320, fontSize: scale * AXIS_FONT,
    volumeText: volumeCaption(chart, labels),
    dividendText: (cash) => fillTemplate(labels.exDividend, { cash: cashText(cash) }),
    busyText: (times) => fillTemplate(labels.busy, { n: times.toFixed(1) }),
  }) : null), [chart, shown, view, width, handheld, scale, labels]);

  const zoomAt = (factor: number, share: number): boolean => {
    if (press.current) return true;
    const next = zoomSpan(span, ranged.length, factor, share);
    if (next.count === span.count) return span.count === (factor > 1 ? MIN_ZOOM_DAYS : ranged.length);
    patch({ zoom: withSpan(view, ranged, next).zoom });
    setHover(next.day);
    return true;
  };
  const onZoomWheel: WidgetZoom = (factor, { clientX }) => {
    const rect = plotRef.current?.getBoundingClientRect();
    if (!layout || !rect || rect.width === 0) return true;
    const at = ((clientX - rect.left) / rect.width) * layout.width;
    return zoomAt(factor, Math.max(0, Math.min(1, (at - layout.left) / (layout.right - layout.left))));
  };
  useWidgetZoom(plotRef, onZoomWheel);

  if (!labels) return null;

  const narrow = width > 0 && width < SIDE_BY_SIDE_MIN;
  const last = shown.length - 1;
  const whole = stockMove(chart, shown[0], shown[last]);
  const picked = drag
    ? [Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)]
    : view.picked.map((date) => ranged.findIndex((day) => day.date === date)).filter((index) => index >= 0).map((index) => index - span.from);
  const move = drag ? stockMove(chart, shown[picked[0]], shown[picked[1]]) : pickedMove(chart, ranged, view);
  const stretch = move && picked[1] - picked[0] + 1;
  const canZoom = stretch !== null && stretch >= MIN_ZOOM_DAYS && stretch < ranged.length && (picked[0] !== 0 || stretch !== span.count);
  const zoomed = span.count < ranged.length;
  const latest = days[days.length - 1];
  const lines = (['ma20', 'ma60', 'index'] as const).filter((line) => shown.some((day) => day[line] !== null));
  const drawnLines = lines.filter((line) => !view.hidden.includes(line));

  const indexOf = (event: React.PointerEvent<HTMLElement>): number => {
    const rect = event.currentTarget.getBoundingClientRect();
    return layout && rect.width > 0 ? layout.indexAt(((event.clientX - rect.left) / rect.width) * layout.width) : 0;
  };
  const mark = (dates: string[]): void => {
    patch({ picked: dates });
    const compared = pickedMove(chart, ranged, { ...view, picked: dates });
    if (compared) announce([`${dateText(compared.from.date)} → ${dateText(compared.to.date)}`, moveText(compared, chart), ...moveNotes(compared, labels)].join(', '));
    else if (dates.length === 1) announce(fillTemplate(t('stockChart.pickSecond'), { date: dateText(dates[0]) }));
  };
  const unmark = (): void => {
    patch({ picked: [] });
    announce(t('stockChart.cleared'));
  };
  const pick = (index: number): void => {
    const day = shown[index].date;
    const [first, second] = view.picked;
    if (first === undefined) mark([day]);
    else if (second === undefined && first !== day) mark([first, day].sort());
    else unmark();
  };

  const onPointerDown = (event: React.PointerEvent<HTMLElement>): void => {
    if (event.button !== 0 || press.current) return;
    const index = indexOf(event);
    press.current = { id: event.pointerId, x: event.clientX, at: performance.now(), index, moved: false };
    setHover(index);
    if (event.pointerType === 'mouse') event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLElement>): void => {
    if (press.current && press.current.id !== event.pointerId) return;
    const index = indexOf(event);
    setHover(index);
    const held = press.current;
    if (!held) return;
    if (Math.abs(event.clientX - held.x) > DRAG_SLACK_PX) held.moved = true;
    if (held.moved && event.pointerType === 'mouse') setDrag({ from: held.index, to: index });
  };
  const onPointerUp = (event: React.PointerEvent<HTMLElement>): void => {
    const held = press.current;
    if (!held || held.id !== event.pointerId) return;
    press.current = null;
    setDrag(null);
    if (!held.moved && Math.abs(event.clientX - held.x) <= DRAG_SLACK_PX) {
      const last = cleared.current;
      cleared.current = null;
      if (event.pointerType !== 'mouse' && performance.now() - held.at > HOLD_MS) return;
      if (last && held.at - last.at < DOUBLE_PRESS_MS && Math.abs(held.x - last.x) <= DRAG_SLACK_PX) return;
      if (view.picked.length === 2) cleared.current = { x: held.x, at: performance.now() };
      pick(held.index);
      return;
    }
    const index = indexOf(event);
    if (event.pointerType === 'mouse' && index !== held.index) mark([shown[held.index].date, shown[index].date].sort());
  };
  const release = (): void => { press.current = null; setDrag(null); setHover(null); };
  const onContextMenu = (event: React.MouseEvent<HTMLElement>): void => {
    if ((event.nativeEvent as PointerEvent).pointerType !== 'mouse') return;
    const dragging = drag !== null;
    release();
    if (!dragging && view.picked.length === 0) return;
    if (!dragging) unmark();
    event.preventDefault();
  };
  const settle = (change: Partial<StockChartView>): void => { release(); patch(change); plotRef.current?.focus({ preventScroll: true }); };
  const zoomToPicked = (): void => {
    if (!move) return;
    settle({ zoom: [move.from.date, move.to.date], picked: [] });
    announce(`${dateText(move.from.date)} – ${dateText(move.to.date)}`);
  };
  const releaseHeld = (event: React.PointerEvent<HTMLElement>): void => { if (press.current?.id === event.pointerId) release(); };

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    const at = hover ?? last;
    const steps: Record<string, number> = {
      ArrowLeft: at - 1, ArrowRight: at + 1, ArrowDown: at - 1, ArrowUp: at + 1,
      PageDown: at - PAGE_DAYS, PageUp: at + PAGE_DAYS, Home: 0, End: last,
    };
    if (event.ctrlKey || event.metaKey || event.altKey || isComposingKey(event.nativeEvent)) return;
    if (event.repeat && ['Enter', ' ', 'Escape'].includes(event.key)) { event.preventDefault(); event.stopPropagation(); return; }
    if (event.key in steps) setHover(Math.max(0, Math.min(last, steps[event.key])));
    else if (event.key === 'Enter' || event.key === ' ') pick(at);
    else if (event.key === '+' || event.key === '=') zoomAt(KEY_ZOOM, (at + 0.5) / shown.length);
    else if (event.key === '-') zoomAt(1 / KEY_ZOOM, (at + 0.5) / shown.length);
    else if (event.key === 'Escape' && press.current) release();
    else if (event.key === 'Escape' && view.picked.length > 0) unmark();
    else if (event.key === 'Escape' && zoomed) { setHover(null); patch({ zoom: undefined }); }
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const hovered = hover === null ? null : shown[hover] ?? null;
  const spoken = hovered ?? shown[last];
  const readoutLeft = hover !== null && layout !== null && layout.x(hover) > layout.width / 2;

  const clear = (
    <Tooltip label={t(view.picked.length === 2 ? 'stockChart.clearHint' : 'stockChart.clearHintOne')} disabled={handheld}>
      <AppButton size="compact-sm" variant="subtle" disabled={drag !== null} onClick={() => { settle({ picked: [] }); announce(t('stockChart.cleared')); }}>{t('stockChart.clear')}</AppButton>
    </Tooltip>
  );
  const back = zoomed && (
    <AppButton size="compact-sm" variant="subtle" onClick={() => settle({ zoom: undefined })}>{fillTemplate(t('stockChart.zoom.back'), { range: labels.ranges[view.range] })}</AppButton>
  );

  return (
    <Box className={styles.card} data-stock-chart={chart.s}>
      <Group gap={10} align="baseline" wrap="wrap">
        <Text component="span" fz="var(--font-size-md)" fw={700} c="var(--text-primary)">{stockChartName(chart)}</Text>
        <Text component="span" fz="var(--font-size-md)" fw={700} c="var(--text-primary)" className={styles.numbers}>{priceText(latest.close, chart.d)}</Text>
        {shown[last] !== latest && <Text component="span" fz="var(--font-size-sm)" c="var(--text-muted)" className={styles.numbers}>{dateText(latest.date)}</Text>}
      </Group>
      <Group gap="4px 12px" align="baseline" wrap="wrap" className={styles.numbers}>
        <Text component="span" fz="var(--font-size-sm)" c="var(--text-muted)">{`${dateText(shown[0].date)} – ${dateText(shown[last].date)}`}</Text>
        <MoveLine move={whole} chart={chart} notes={moveNotes(whole, labels)} />
      </Group>

      <Flex gap={8} mt={10} mb={8} direction={narrow ? 'column' : 'row'}>
        <VisuallyHidden id={`${ids}-range`}>{t('stockChart.range.label')}</VisuallyHidden>
        <AppSegmentedControl
          value={zoomed ? '' : view.range}
          options={stockRanges(chart).map((range) => ({ value: range, label: labels.ranges[range] }))}
          onChange={(range) => { release(); patch(withRange(chart, days, view, range as StockRange)); }}
          fullWidth={handheld}
          size="xs"
          quiet
          aria-labelledby={`${ids}-range`}
        />
        {!onlyLine(chart) && <VisuallyHidden id={`${ids}-style`}>{t('stockChart.style.label')}</VisuallyHidden>}
        {!onlyLine(chart) && <AppSegmentedControl
          value={view.style}
          options={[{ value: 'candle', label: t('stockChart.style.candle') }, { value: 'line', label: t('stockChart.style.line') }]}
          onChange={(style) => patch({ style: style === 'line' ? 'line' : 'candle' })}
          fullWidth={handheld}
          size="xs"
          quiet
          aria-labelledby={`${ids}-style`}
        />}
      </Flex>

      <Box
        ref={plot}
        className={styles.plot}
        role="slider"
        tabIndex={0}
        aria-label={`${chartSummary(chart, whole, labels)} ${t('stockChart.keys')}`}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={hover ?? last}
        aria-valuetext={`${dateText(spoken.date)} ${dayRows(spoken, chart, t, drawnLines).map((row) => `${row.label} ${row.value}`).join(', ')}`}
        data-own-swipe
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={releaseHeld}
        onLostPointerCapture={releaseHeld}
        onPointerLeave={() => { if (!press.current) setHover(null); }}
        onBlur={release}
        onKeyDown={onKeyDown}
        onContextMenu={onContextMenu}
        style={{ minHeight: handheld ? 280 : 320 }}
      >
        {layout && <StockPlot layout={layout} shown={shown} volumeLabel={volumeCaption(chart, labels)} picked={picked} hover={hover} summary="" />}
        {hovered && layout && (
          <Stack gap={2} className={styles.readout} style={readoutLeft ? { left: 4 } : { right: layout.width - layout.right + 4 }}>
            <Text fz="var(--font-size-sm)" fw={700} c="var(--text-primary)" className={styles.numbers}>{dateText(hovered.date)}</Text>
            {dayRows(hovered, chart, t, drawnLines).map((row) => (
              <Group key={row.label} justify="space-between" gap={16} wrap="nowrap">
                <Group gap={6} wrap="nowrap">
                  {row.line && <span className="stock-key" data-line={row.line} />}
                  <Text component="span" fz="var(--font-size-sm)" c="var(--text-muted)">{row.label}</Text>
                </Group>
                <Text component="span" fz="var(--font-size-sm)" fw={600} c="var(--text-primary)" className={styles.numbers}>{row.value}</Text>
              </Group>
            ))}
          </Stack>
        )}
      </Box>

      <Group gap={4} mt={6} wrap="wrap" role="group" aria-label={t('stockChart.lines')}>
        {view.style === 'line' && <span className={styles.key}><span className="stock-key" data-line="close" />{priceLineName(chart, labels)}</span>}
        {lines.map((line) => (
          <UnstyledButton
            key={line}
            className={styles.toggle}
            aria-pressed={!view.hidden.includes(line)}
            onClick={() => patch({ hidden: view.hidden.includes(line) ? view.hidden.filter((one) => one !== line) : [...view.hidden, line] })}
          >
            <span className="stock-key" data-line={line} />
            {labels.lines[line]}
          </UnstyledButton>
        ))}
        {layout?.weekly && <Text component="span" fz="var(--font-size-sm)" c="var(--text-muted)">{labels.weekly}</Text>}
      </Group>

      {move ? (
        <Group gap="6px 12px" mt={6} pt={8} align="center" wrap="wrap" className={styles.numbers} style={{ borderTop: '1px solid var(--border)' }}>
          <Text component="span" fz="var(--font-size-sm)" c="var(--text-muted)">{`${dateText(move.from.date)} → ${dateText(move.to.date)}`}</Text>
          <MoveLine move={move} chart={chart} notes={moveNotes(move, labels)} />
          <Group gap={6} wrap="wrap">
            {canZoom && <AppButton size="compact-sm" variant="light" disabled={drag !== null} onClick={zoomToPicked}>{t('stockChart.zoom.button')}</AppButton>}
            {onAsk && <AppButton size="compact-sm" variant="light" disabled={drag !== null} onClick={() => onAsk(questionAbout(chart, move, t))}>{t('stockChart.ask.button')}</AppButton>}
            {clear}
            {back}
          </Group>
        </Group>
      ) : (
        <Group gap="4px 8px" mt={4} align="center" wrap="wrap">
          <Text component="span" fz="var(--font-size-sm)" c="var(--text-muted)">
            {view.picked.length === 1
              ? fillTemplate(t('stockChart.pickSecond'), { date: dateText(view.picked[0]) })
              : fillTemplate(t(handheld ? 'stockChart.hintTouch' : 'stockChart.hint'), { key: isMac ? '⌘' : 'Ctrl' })}
          </Text>
          {view.picked.length === 1 && clear}
          {back}
        </Group>
      )}

      <Group gap={8} mt={4} justify="space-between" wrap="wrap">
        <Text component="span" fz="var(--font-size-sm)" c="var(--text-muted)">{sourceText(chart, days[days.length - 1], labels)}</Text>
        <AppButton size="compact-sm" variant="subtle" aria-expanded={tableOpen} onClick={() => setTableOpen(!tableOpen)}>
          {t(tableOpen ? 'stockChart.tableHide' : 'stockChart.tableShow')}
        </AppButton>
      </Group>
      {tableOpen && <DayTable chart={chart} shown={shown} t={t} />}
    </Box>
  );
});
StockChartCard.displayName = 'StockChartCard';
