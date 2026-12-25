import React, { useId } from 'react';
import { Box, Group, Text, UnstyledButton } from '@mantine/core';
import { ChevronDown } from 'lucide-react';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { clockText, delayNow, delayReadAt, taipeiNow, timeAtVia, type TimetableRow as Row, type TimetableWidget } from '../../../../shared/widgets/timetable';
import {
  amountText, changeOf, classText, fareOf, legsOf, otherStations, rideText, rideTimes, sharedRemark, spanText, trainText, type TimetableLabels,
} from '../../../../shared/widgets/timetableLabels';
import { AppButton } from '../AppButton';
import { TimetableStops } from './TimetableStops';
import styles from './timetable.module.css';

interface TimetableRowProps {
  row: Row;
  widget: TimetableWidget;
  now: number;
  passed: boolean;
  open: boolean;
  via?: string;
  onToggle: () => void;
  onPick?: () => void;
  labels: TimetableLabels;
  t: (key: string) => string;
}

const Times: React.FC<{ ride: Pick<Row, 'd' | 'a'>; labels: TimetableLabels }> = ({ ride, labels }) => {
  const { from, to, after } = rideTimes(ride);
  const nextDay = <Box component="span" className={styles.nextDay}>{labels.nextDay}</Box>;
  return (
    <>
      {after === 'both' && <>{nextDay}{' '}</>}
      {to === null ? fillTemplate(labels.departs, { time: from }) : (
        <>{from}{' '}<Box component="span" role="img" aria-label={labels.until} className={styles.arrow}>→</Box>{' '}{to}</>
      )}
      {after === 'arrival' && <>{' '}{nextDay}</>}
    </>
  );
};

const Legs: React.FC<Pick<TimetableRowProps, 'widget' | 'labels' | 'via' | 't'> & { legs: NonNullable<Row['x']> }> = ({ legs, widget, labels, via, t }) => {
  const { from, to, wait } = changeOf(legs, widget);
  const change = fillTemplate(to ? t('widget.timetable.change.walk') : t('widget.timetable.change.same'), { from, to: to ?? from, wait: spanText(wait, labels) });
  return legs.map((leg, index) => (
    <React.Fragment key={index}>
      {index > 0 && <Box className={styles.leg}>{change}</Box>}
      <Box className={styles.leg}>
        <Text component="span" fz="inherit" fw={600} c="var(--text-primary)"><Times ride={leg} labels={labels} /></Text>
        <Box component="span" className={styles.name}>{[trainText(leg, labels), classText(leg)].filter(Boolean).join(' ')}</Box>
        <Box component="span">{`${widget.s[leg.f]} → ${widget.s[leg.t]}`}</Box>
      </Box>
      <TimetableStops ride={leg} widget={widget} via={via} t={t} />
    </React.Fragment>
  ));
};

function viaText(row: Row, widget: TimetableWidget, via: string | undefined): string {
  const stop = via === undefined ? null : timeAtVia(row, widget, via);
  return stop ? `${stop.name} ${[stop.at, stop.until].filter((at) => at !== undefined).map(clockText).join('–')}` : '';
}

type Detail = [string, string];

function faresOf({ row, widget, labels, t }: Pick<TimetableRowProps, 'row' | 'widget' | 'labels' | 't'>): Detail[] {
  const fare = fareOf(row, widget);
  const rail = row.o === 'thsr' || row.o === 'tra';
  const prices: [string, number | undefined][] = fare ? [
    [rail ? t('widget.timetable.fare.adult') : t('widget.timetable.fare.card'), fare.a],
    [t('widget.timetable.fare.half'), fare.h],
    [row.o === 'tra' ? t('widget.timetable.fare.businessTra') : t('widget.timetable.fare.business'), fare.b],
    [t('widget.timetable.fare.unreserved'), fare.u],
  ] : [];
  return [
    ...(rail && !row.i ? [[t('widget.timetable.detail.stations'), `${widget.s[row.f]} → ${widget.s[row.t]}`] as Detail] : []),
    ...prices.flatMap(([name, amount]): Detail[] => (amount === undefined ? [] : [[name, amountText(amount, labels)]])),
  ];
}

function remarksOf({ row, widget, labels, t }: Pick<TimetableRowProps, 'row' | 'widget' | 'labels' | 't'>): Detail[] {
  const remark = sharedRemark(widget) ? undefined : row.h;
  return [
    ...(row.c ? [[t('widget.timetable.detail.discounts'), row.c.join(labels.and)] as Detail] : []),
    ...(remark ? [[t('widget.timetable.detail.remark'), remark] as Detail] : []),
  ];
}

const Details: React.FC<{ of: readonly Detail[] }> = ({ of }) => of.map(([name, value]) => (
  <Box key={name} className={styles.detail}>
    <Box component="span" className={styles.detailName}>{name}</Box>
    <Text component="span" fz="inherit" c="var(--text-primary)">{value}</Text>
  </Box>
));

export const TimetableRow = React.memo<TimetableRowProps>(({ row, widget, now, passed, open, via, onToggle, onPick, labels, t }) => {
  const id = useId();
  const fare = fareOf(row, widget);
  const late = delayNow(widget, row, now);
  const stations = otherStations(row, widget);
  const fares = row.x ? [] : faresOf({ row, widget, labels, t });
  const remarks = row.x ? [] : remarksOf({ row, widget, labels, t });
  const opens = onPick !== undefined || row.x !== undefined || row.i !== undefined || fares.length + remarks.length > 0;
  const viaTime = viaText(row, widget, via);

  const face = (
    <>
      <Box component="span" className={styles.times}><Times ride={row} labels={labels} /></Box>
      <Box component="span" className={styles.ride}>{rideText(row, labels)}</Box>
      <Box component="span" className={styles.train}>
        {legsOf(row).map((leg, index) => (
          <Box component="span" key={index}>
            {index > 0 && `${t('widget.timetable.change.then')} `}
            <Box component="span" className={styles.name}>{trainText(leg, labels)}</Box>
            {classText(leg) && ` ${classText(leg)}`}
          </Box>
        ))}
        {stations && <Box component="span">{stations}</Box>}
        {viaTime && <Box component="span" className={styles.name}>{viaTime}</Box>}
        {late !== undefined && (
          <Box component="span" className={styles.late}>
            {fillTemplate(t('widget.timetable.late'), { minutes: late, time: clockText(taipeiNow(delayReadAt(widget, row)).minutes) })}
          </Box>
        )}
        {passed && <Box component="span">{t('widget.timetable.passed')}</Box>}
      </Box>
      <Box component="span" className={styles.fare}>
        {fare ? amountText(fare.a, labels) : fare === null && <Box component="span" role="img" aria-label={t('widget.timetable.fare.none')}>—</Box>}
      </Box>
      <Box component="span" className={styles.mark}>{opens && <ChevronDown size={14} aria-hidden />}</Box>
    </>
  );
  return (
    <Box component="li" className={styles.row} data-passed={passed || undefined}>
      {opens
        ? <UnstyledButton className={styles.face} aria-expanded={open} aria-controls={open ? id : undefined} onClick={onToggle}>{face}</UnstyledButton>
        : <Box className={styles.face}>{face}</Box>}
      {open && opens && (
        <Box id={id} className={styles.details}>
          {row.x ? <Legs legs={row.x} widget={widget} labels={labels} via={via} t={t} /> : (
            <>
              <Details of={fares} />
              <TimetableStops ride={row} widget={widget} via={via} t={t} />
              <Details of={remarks} />
            </>
          )}
          {onPick && (
            <Group mt={6}>
              <AppButton variant="light" size="compact-sm" className={styles.small} onClick={onPick}>{t('widget.timetable.pick.button')}</AppButton>
            </Group>
          )}
        </Box>
      )}
    </Box>
  );
});
TimetableRow.displayName = 'TimetableRow';
