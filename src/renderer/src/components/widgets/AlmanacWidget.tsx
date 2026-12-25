import React, { useContext, useLayoutEffect, useRef } from 'react';
import { Box, Text } from '@mantine/core';
import { addDays, addMonths } from '../../../../shared/dateSpan';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { ALMANAC_FIRST_YEAR, ALMANAC_LAST_YEAR, otherMonth, type AlmanacWidget as Almanac } from '../../../../shared/widgets/almanac';
import { almanacNotes, dateText, foundText, monthText } from '../../../../shared/widgets/almanacLabels';
import { taipeiNow } from '../../../../shared/widgets/timetable';
import { firstShown } from '../../../../shared/widgets/turnWidgets';
import { useNow } from '../../hooks/useNow';
import { useTurnWidget, type WidgetProps } from '../../hooks/useTurnWidget';
import { announce } from '../../store/announcerStore';
import { useWidgetStore } from '../../store/widgetStore';
import { MarkdownLabelsContext } from '../../utils/markdownConfig';
import { AppButton } from '../AppButton';
import { SelectDropdown } from '../SelectDropdown';
import { AlmanacDay } from './AlmanacDay';
import { AlmanacMonth } from './AlmanacMonth';
import { gridMove } from './gridKeys';
import { Pager } from './Pager';
import { WidgetCard } from './WidgetCard';
import { WidgetRead } from './WidgetRead';
import styles from './almanac.module.css';

const YEARS = Array.from({ length: ALMANAC_LAST_YEAR - ALMANAC_FIRST_YEAR + 1 }, (_, i) => ALMANAC_FIRST_YEAR + i);
const hasDay = (day: string): boolean => otherMonth(day.slice(0, 7), 0) !== null;

export const AlmanacWidget = React.memo<WidgetProps<Almanac>>(({ opened, slot, t, onAsk }) => {
  const labels = useContext(MarkdownLabelsContext)?.almanac;
  const { shown: { widget, view }, look, asked } = useTurnWidget(slot, opened);
  const { day: today } = taipeiNow(useNow());
  const grid = useRef<HTMLDivElement>(null);
  const wanted = useRef<string | null>(null);
  const tried = useRef<string | null>(null);
  const then = useRef<'focus' | 'say' | null>(null);

  useLayoutEffect(() => {
    const cells = grid.current;
    const held = document.activeElement;
    if (then.current === 'say' && labels) announce(dateText(view.d, labels));
    else if (then.current === 'focus' && (held === document.body || cells?.contains(held))) cells?.querySelector<HTMLElement>('[data-selected]')?.focus();
    then.current = null;
  }, [view.d, labels]);

  if (!labels) return null;

  const go = (day: string, after: typeof then.current = null): void => {
    then.current = after;
    if (Object.hasOwn(widget.e, day)) {
      wanted.current = null;
      look({ d: day });
      return;
    }
    wanted.current = day;
    tried.current = day;
    void useWidgetStore.getState().ask(slot, { k: 'almanac', m: day.slice(0, 7), s: opened.q.s }, (read) => {
      if (wanted.current !== day) return useWidgetStore.getState().shown[slot] ?? firstShown(opened);
      const month = read as Almanac;
      return { widget: opened.h ? { ...month, h: opened.h } : month, view: { d: day } };
    }).then(() => {
      if (wanted.current === day) wanted.current = null;
    });
  };
  const goTo = (day: string | undefined): (() => void) | undefined => (day === undefined ? undefined : () => go(day));
  const by = (move: (from: string) => string): (() => void) | undefined => (hasDay(move(view.d)) ? () => {
    const day = move(wanted.current ?? view.d);
    if (hasDay(day)) go(day);
  } : undefined);
  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const from = wanted.current ?? view.d;
    const move = gridMove(event.key, new Date(`${from}T00:00:00Z`).getUTCDay(), 7, event.shiftKey);
    if (!move) return;
    event.preventDefault();
    const day = 'by' in move ? addDays(from, move.by) : addMonths(from, move.page);
    if (hasDay(day)) go(day, 'focus');
  };

  const date = dateText(view.d, labels);
  const [year, month] = widget.q.m.split('-').map(Number);
  const pickMonth = (toYear: number, toMonth: number): void => go(addMonths(view.d, (toYear - year) * 12 + toMonth - month), 'say');
  const found = opened.h;
  const searched = found !== undefined && found.w.length > 0;

  return (
    <WidgetCard kind="almanac" title={labels.title} foot={almanacNotes(widget, labels).map((note) => <Text key={note} fz="inherit" c="inherit">{note}</Text>)}>
      {found && (
        <Box className={styles.found}>
          <Text className={styles.foundWords}>{foundText(found, labels)}</Text>
          <Pager
            range={found.d.includes(view.d)
              ? fillTemplate(t('widget.almanac.foundAt'), { day: date, n: found.d.indexOf(view.d) + 1, count: found.d.length })
              : t('widget.almanac.foundOther')}
            before={{ label: searched ? t('widget.almanac.foundPrevious') : t('widget.almanac.lookedPrevious'), go: goTo(found.d.filter((day) => day < view.d).at(-1)) }}
            after={{ label: searched ? t('widget.almanac.foundNext') : t('widget.almanac.lookedNext'), go: goTo(found.d.find((day) => day > view.d)) }}
          />
        </Box>
      )}
      <Box className={styles.body} aria-busy={asked?.state === 'reading'}>
        <Box>
          <Pager
            worded={false}
            range={date}
            before={{ label: t('widget.almanac.monthPrevious'), go: by((day) => addMonths(day, -1)) }}
            after={{ label: t('widget.almanac.monthNext'), go: by((day) => addMonths(day, 1)) }}
          >
            <Box className={styles.picks}>
              <SelectDropdown
                aria-label={t('widget.almanac.pick.year')}
                size="xs"
                w="6.5rem"
                value={String(year)}
                options={YEARS.map((one) => ({ value: String(one), label: fillTemplate(t('widget.almanac.pick.yearOption'), { year: one }) }))}
                onChange={(value) => pickMonth(Number(value), month)}
              />
              <SelectDropdown
                aria-label={t('widget.almanac.pick.month')}
                size="xs"
                w="5rem"
                value={String(month)}
                options={labels.months.map((label, i) => ({ value: String(i + 1), label }))}
                onChange={(value) => pickMonth(year, Number(value))}
              />
            </Box>
          </Pager>
          <AlmanacMonth
            ref={grid}
            widget={widget}
            found={found?.d}
            foundName={searched ? t('widget.almanac.mark.foundName') : t('widget.almanac.mark.lookedName')}
            name={monthText(widget.q.m, labels)}
            selected={view.d}
            today={today}
            labels={labels}
            t={t}
            onPick={(day) => { if (hasDay(day)) go(day, 'focus'); }}
            onKeyDown={onKeyDown}
          />
          <Box className={styles.dayPager}>
            <Pager
              worded
              range={date}
              before={{ label: t('widget.almanac.dayPrevious'), go: by((day) => addDays(day, -1)) }}
              after={{ label: t('widget.almanac.dayNext'), go: by((day) => addDays(day, 1)) }}
            >
              {view.d === today
                ? <Text component="span" fz="var(--font-size-sm)" c="var(--text-muted)">{t('widget.almanac.today')}</Text>
                : <AppButton variant="light" size="compact-sm" className={styles.toToday} onClick={() => go(today, 'focus')}>{t('widget.almanac.toToday')}</AppButton>}
            </Pager>
          </Box>
          {asked?.state === 'error' && <WidgetRead asked={asked} onAgain={() => go(tried.current ?? `${asked.query.k === 'almanac' ? asked.query.m : widget.q.m}-01`, 'focus')} t={t} />}
        </Box>
        <AlmanacDay date={view.d} entry={widget.e[view.d]} labels={labels} t={t} onAsk={onAsk} />
      </Box>
    </WidgetCard>
  );
});
AlmanacWidget.displayName = 'AlmanacWidget';
