import React, { useMemo } from 'react';
import { Box, UnstyledButton } from '@mantine/core';
import type { AlmanacWidget } from '../../../../shared/widgets/almanac';
import { dayText, gridWeeks, type AlmanacLabels, type GridDay } from '../../../../shared/widgets/almanacLabels';
import styles from './almanac.module.css';

interface AlmanacMonthProps {
  widget: AlmanacWidget;
  found?: readonly string[];
  foundName: string;
  name: string;
  selected: string;
  today: string;
  labels: AlmanacLabels;
  t: (key: string) => string;
  onPick: (day: string) => void;
  onKeyDown: (event: React.KeyboardEvent) => void;
}

export const AlmanacMonth = React.forwardRef<HTMLDivElement, AlmanacMonthProps>(({ widget, found, foundName, name, selected, today, labels, t, onPick, onKeyDown }, ref) => {
  const weeks = useMemo(() => gridWeeks(widget, found), [widget, found]);
  const nameOf = (day: GridDay): string => [
    dayText(day.date, labels),
    day.g === 'month' ? `${day.t}初一` : day.t,
    ...(day.date === today ? [t('widget.almanac.today')] : []),
    ...(day.o ? [day.o === 'off' ? labels.offName : labels.workName] : []),
    ...(day.ringed ? [foundName] : []),
  ].join(labels.and);

  return (
    <Box ref={ref} role="grid" aria-label={name} onKeyDown={onKeyDown}>
      <Box role="row" className={styles.week}>
        {labels.columns.map((column, i) => (
          <Box key={column} role="columnheader" aria-label={labels.weekdays[i]} className={styles.column} data-rest={i === 0 || i === 6 || undefined}>{column}</Box>
        ))}
      </Box>
      {weeks.map((week) => (
        <Box key={week[0].date} role="row" className={styles.week}>
          {week.map((day) => (
            <Box key={day.date} role="gridcell" aria-selected={day.date === selected}>
              <UnstyledButton
                className={styles.day}
                tabIndex={day.date === selected ? 0 : -1}
                aria-label={nameOf(day)}
                aria-current={day.date === today ? 'date' : undefined}
                data-day={day.date}
                data-selected={day.date === selected || undefined}
                data-outside={day.inMonth ? undefined : ''}
                data-rest={day.rest || undefined}
                data-ringed={day.ringed || undefined}
                onClick={() => onPick(day.date)}
              >
                {day.date === today && <Box component="span" className={styles.todayMark}>{t('widget.almanac.mark.today')}</Box>}
                {day.o && <Box component="span" className={styles.mark} data-work={day.o === 'work' || undefined}>{day.o === 'off' ? labels.off : labels.work}</Box>}
                <Box component="span" className={styles.number}>{Number(day.date.slice(8))}</Box>
                <Box component="span" className={styles.lunar} data-kind={day.g}>{day.t}</Box>
              </UnstyledButton>
            </Box>
          ))}
        </Box>
      ))}
    </Box>
  );
});
AlmanacMonth.displayName = 'AlmanacMonth';
