import React, { useContext, useId, useRef, useState } from 'react';
import { Anchor, Box, Group, Text, VisuallyHidden } from '@mantine/core';
import { TriangleExclamationPoint } from 'lucide-react';
import { daysBetween } from '../../../../shared/dateSpan';
import { fillTemplate } from '../../../../shared/fillTemplate';
import {
  changesLeftOut, fittingFilter, hasPassed, operatorsIn, otherDay, pageFrom, taipeiNow, TIMETABLE_DAYS_AHEAD, TIMETABLE_PAGE, timetableRows, viaKey, viaStations, viewOfDay,
  type TimetableFilter, type TimetableQuery, type TimetableRow as Row, type TimetableView, type TimetableWidget as Timetable,
} from '../../../../shared/widgets/timetable';
import { dayText, gapTexts, noteTexts, pickedTrainText, rangeText, routeText, timetableSites, titleText, viaName } from '../../../../shared/widgets/timetableLabels';
import { clipboardApi } from '../../api/electronApi';
import { useNow } from '../../hooks/useNow';
import { useTurnWidget, type WidgetProps } from '../../hooks/useTurnWidget';
import { announce } from '../../store/announcerStore';
import { useWidgetStore } from '../../store/widgetStore';
import { MarkdownLabelsContext } from '../../utils/markdownConfig';
import { AppButton } from '../AppButton';
import { AppSegmentedControl } from '../AppSegmentedControl';
import { SelectDropdown } from '../SelectDropdown';
import { Pager } from './Pager';
import { TimetableRow } from './TimetableRow';
import { WidgetCard } from './WidgetCard';
import { WidgetRead } from './WidgetRead';
import styles from './timetable.module.css';

const ALL = 'all';
const NO_ROWS: ReadonlySet<Row> = new Set();

export const TimetableWidget = React.memo<WidgetProps<Timetable>>(({ opened, slot, t, onAsk }) => {
  const labels = useContext(MarkdownLabelsContext)?.timetable;
  const { shown: { widget, view }, look, ask, asked } = useTurnWidget(slot, opened);
  const [openRows, setOpenRows] = useState(NO_ROWS);
  const card = useRef<HTMLDivElement>(null);
  const ids = useId();
  const now = useNow();
  if (!labels) return null;

  const { day: today } = taipeiNow(now);
  const rows = timetableRows(widget, view);
  const page = rows.slice(view.from, view.from + TIMETABLE_PAGE);
  const passed = rows.map((row) => hasPassed(widget, row, now));
  const over = widget.w.every((row) => hasPassed(widget, row, now));
  const range = rangeText(view.from, page.length, rows.length, labels);
  const turnTo = (from: number): void => look({ ...view, from: pageFrom(from, rows.length) });

  const nameDay = (day: string): string => {
    const ahead = daysBetween(today, day);
    const word = ahead === 0 ? t('widget.timetable.today') : ahead === 1 ? t('widget.timetable.tomorrow') : '';
    return [word, dayText(day, labels, today)].filter(Boolean).join(' ');
  };
  const wanted = asked?.query.k === 'timetable' ? asked.query : null;
  const readDay = async (query: TimetableQuery): Promise<Timetable | null> => {
    const read = await ask(query, (found) => viewOfDay(found, opened, (useWidgetStore.getState().shown[slot]?.view as TimetableView | undefined) ?? view, Date.now()));
    if (read) setOpenRows(NO_ROWS);
    return read;
  };
  const standing = wanted && asked?.state !== 'error' ? wanted : widget.q;
  const dayEnd = (days: number): { label: string; go?: () => void } => {
    const query = otherDay(standing, days, today);
    return { label: days < 0 ? t('widget.timetable.dayBefore') : t('widget.timetable.dayAfter'), ...(query ? { go: () => { void readDay(query); } } : {}) };
  };
  const readToday = async (): Promise<void> => {
    if (asked?.state === 'reading') return;
    if (!await readDay({ ...widget.q, d: today })) return;
    announce(nameDay(today));
    if (document.activeElement === document.body) card.current?.focus();
  };

  const operators = operatorsIn(widget);
  const filters = operators.length > 1 && operators.every((one) => timetableRows(widget, { only: one }).length < widget.w.length) ? operators : [];
  const pick = (next: TimetableFilter): void => {
    const kept = timetableRows(widget, next);
    const from = kept.findIndex((row) => row.d >= page[0].d);
    look({ from: pageFrom(from < 0 ? kept.length : from, kept.length), ...next });
  };

  const stops = viaStations(widget, view.only);
  const pickOperator = (value: string): void => pick(fittingFilter(widget, { only: value, via: view.via }));
  const pickStop = (value: string): void => pick({ ...(view.only ? { only: view.only } : {}), ...(value === ALL ? {} : { via: value }) });

  const upcoming = passed.indexOf(false);
  const away = widget.q.d === today && upcoming >= 0 && (upcoming < view.from || upcoming >= view.from + page.length);
  const toggle = (row: Row): void => setOpenRows((held) => {
    const next = new Set(held);
    if (!next.delete(row)) next.add(row);
    return next;
  });

  return (
    <WidgetCard
      ref={card}
      kind="timetable"
      title={routeText(widget)}
      aside={titleText(operators, labels)}
      foot={(
        <>
          {noteTexts(widget, page, labels).map((note) => <Text key={note} fz="inherit" c="inherit">{note}</Text>)}
          <Group gap="0 14px">
            {timetableSites(widget, labels).map(({ name, url }) => (
              <Anchor key={url} href={url} fz="inherit" c="var(--accent-text)" onClick={(event) => { event.preventDefault(); void clipboardApi.openExternalUrl(url); }}>{name}</Anchor>
            ))}
          </Group>
        </>
      )}
    >
      <Pager range={nameDay(widget.q.d)} before={dayEnd(-1)} after={dayEnd(1)} />
      {widget.q.d < today && (
        <Box className={styles.old}>
          <Text component="span" fz="inherit">{fillTemplate(t('widget.timetable.old'), { day: dayText(widget.q.d, labels, today) })}</Text>
          <AppButton variant="light" size="compact-sm" className={styles.small} aria-disabled={asked?.state === 'reading' || undefined} onClick={() => { void readToday(); }}>
            {t('widget.timetable.toToday')}
          </AppButton>
        </Box>
      )}
      {widget.q.d === today && over && <Text fz="inherit" ta="center" mt={8}>{changesLeftOut(widget) ? t('widget.timetable.overDirect') : t('widget.timetable.over')}</Text>}
      {daysBetween(today, widget.q.d) >= TIMETABLE_DAYS_AHEAD[widget.q.m] && (
        <Text fz="inherit" c="var(--text-muted)" ta="center" mt={8}>{fillTemplate(t('widget.timetable.limit'), { days: TIMETABLE_DAYS_AHEAD[widget.q.m] })}</Text>
      )}
      <WidgetRead
        asked={asked}
        none={wanted ? fillTemplate(asked?.far ? t('widget.timetable.notYet') : t('widget.timetable.none'), { day: dayText(wanted.d, labels, today) }) : undefined}
        onAgain={() => { if (wanted) void readDay(wanted); }}
        t={t}
      />
      {gapTexts(widget, labels).map((text) => (
        <Box key={text} className={styles.gap}>
          <Box component="span" className={styles.gapMark}><TriangleExclamationPoint size={14} aria-hidden /></Box>
          <Text component="span" fz="inherit" c="var(--text-primary)">{text}</Text>
        </Box>
      ))}
      <Box className={styles.pages}>
        {rows.length > TIMETABLE_PAGE || filters.length > 0 || view.via !== undefined ? (
          <Pager
            worded
            range={range}
            before={{ label: t('widget.timetable.earlier'), ...(view.from > 0 ? { go: () => turnTo(view.from - TIMETABLE_PAGE) } : {}) }}
            after={{ label: t('widget.timetable.later'), ...(view.from + page.length < rows.length ? { go: () => turnTo(view.from + TIMETABLE_PAGE) } : {}) }}
          />
        ) : <Text fz="var(--font-size-md)" fw={600} c="var(--text-primary)" ta="center">{range}</Text>}
        {(filters.length > 0 || stops.length > 0) && (
          <Box className={styles.filter}>
            {filters.length > 0 && (
              <Box className={styles.operators}>
                <VisuallyHidden id={`${ids}-filter`}>{t('widget.timetable.filter')}</VisuallyHidden>
                <AppSegmentedControl
                  value={view.only ?? ALL}
                  options={[{ value: ALL, label: t('widget.timetable.all') }, ...filters.map((one) => ({ value: one, label: labels.operators[one] }))]}
                  onChange={pickOperator}
                  size="xs"
                  quiet
                  aria-labelledby={`${ids}-filter`}
                />
              </Box>
            )}
            {stops.length > 0 && (
              <Box className={styles.via}>
                <Text id={`${ids}-via`} component="span" fz="inherit">{t('widget.timetable.via')}</Text>
                <SelectDropdown
                  value={view.via ?? ALL}
                  options={[{ value: ALL, label: t('widget.timetable.viaAny') }, ...stops.map((one) => ({ value: viaKey(one), label: viaName(one, stops, labels) }))]}
                  onChange={pickStop}
                  size="xs"
                  w="9.5rem"
                  aria-labelledby={`${ids}-via`}
                />
              </Box>
            )}
          </Box>
        )}
      </Box>
      <Box component="ul" role="list" className={styles.list} aria-label={`${nameDay(widget.q.d)} ${range}`}>
        {page.map((row, index) => (
          <TimetableRow
            key={view.from + index}
            row={row}
            widget={widget}
            now={now}
            passed={!over && passed[view.from + index]}
            open={openRows.has(row)}
            via={view.via}
            onToggle={() => toggle(row)}
            onPick={onAsk ? () => onAsk(pickedTrainText(row, widget, labels)) : undefined}
            labels={labels}
            t={t}
          />
        ))}
      </Box>
      {away && (
        <Group justify="center" mt={8}>
          <AppButton
            variant="light"
            size="compact-sm"
            className={styles.small}
            onClick={() => {
              card.current?.focus();
              const from = pageFrom(upcoming, rows.length);
              look({ ...view, from });
              announce(rangeText(from, Math.min(TIMETABLE_PAGE, rows.length), rows.length, labels));
            }}
          >
            {t('widget.timetable.toNow')}
          </AppButton>
        </Group>
      )}
    </WidgetCard>
  );
});
TimetableWidget.displayName = 'TimetableWidget';
