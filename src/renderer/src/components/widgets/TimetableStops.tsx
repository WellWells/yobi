import React from 'react';
import { Box, Text } from '@mantine/core';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { clockText, stopsOnTheWay, viaKey, type TimetableLeg, type TimetableWidget } from '../../../../shared/widgets/timetable';
import styles from './timetable.module.css';

const LONG_STOP_MIN = 3;

interface TimetableStopsProps {
  ride: Pick<TimetableLeg, 'o' | 'd' | 'f' | 't' | 'i' | 'z'> & { a: number | null };
  widget: TimetableWidget;
  via?: string;
  t: (key: string) => string;
}

export function TimetableStops({ ride, widget, via, t }: TimetableStopsProps): React.ReactElement | null {
  const stops = stopsOnTheWay(ride);
  if (!stops || ride.a === null) return null;
  const { s: names } = widget;
  const summary = stops.length === 0 ? t('widget.timetable.stops.none') : fillTemplate(t('widget.timetable.stops.count'), { count: stops.length });
  const leaving = ride.o === 'thsr' && stops.length > 0 && stops.every(({ stands }) => stands === 0);
  const calls = [
    { name: names[ride.f], at: ride.d, note: t('widget.timetable.stops.on'), end: true },
    ...stops.map(({ station, arrives, stands }) => ({
      name: names[station], at: arrives, end: false, note: stands >= LONG_STOP_MIN ? fillTemplate(t('widget.timetable.stops.stands'), { minutes: stands }) : '',
    })),
    { name: names[ride.t], at: ride.a, note: t('widget.timetable.stops.off'), end: true },
  ];
  return (
    <Box className={styles.stops}>
      <Text fz="inherit" c="var(--text-muted)">
        {[
          summary,
          ride.z === undefined ? '' : fillTemplate(t('widget.timetable.stops.bound'), { station: names[ride.z] }),
          leaving ? t('widget.timetable.stops.leaving') : '',
        ].filter(Boolean).join(t('widget.timetable.stops.comma'))}
      </Text>
      <Box component="ol" role="list" className={styles.track} aria-label={t('widget.timetable.stops')}>
        {calls.map(({ name, at, note, end }, index) => (
          <Box component="li" key={index} className={styles.stop} data-end={end || undefined} data-via={viaKey({ o: ride.o, name }) === via || undefined}>
            <Box component="span" className={styles.stopTime}>{clockText(at)}</Box>
            <Box component="span" className={styles.stopName}>{name}</Box>
            {note && <Box component="span" className={styles.stopNote}>{note}</Box>}
          </Box>
        ))}
      </Box>
    </Box>
  );
}
