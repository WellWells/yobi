import React, { useId } from 'react';
import { Box, Text, UnstyledButton, VisuallyHidden } from '@mantine/core';
import { ChevronDown, TriangleExclamationPoint } from 'lucide-react';
import {
  boardFrom, comingTrains, hasLeft, isOldBoard, METRO_PAGE, metroPage, metroPageFrom, nextListed, wayOver, type MetroView, type MetroWay as Way, type MetroWidget,
} from '../../../../shared/widgets/metro';
import { comingText, firstLastTexts, gapText, headwayText, trainClock, trainNote, wayText, type MetroLabels } from '../../../../shared/widgets/metroLabels';
import { rangeText } from '../../../../shared/widgets/timetableLabels';
import { AppButton } from '../AppButton';
import { Pager } from './Pager';
import styles from './metro.module.css';

interface MetroWayProps {
  way: Way;
  index: number;
  widget: MetroWidget;
  view: MetroView;
  now: number;
  onLook: (view: MetroView) => void;
  labels: MetroLabels;
  t: (key: string) => string;
}

function DayTrains({ widget, view, now, onLook, labels, t }: Omit<MetroWayProps, 'way' | 'index'>): React.ReactElement | null {
  const page = metroPage(widget, view, now);
  if (!page) return null;
  const { way, from, total, trains } = page;
  const range = rangeText(from, trains.length, total, labels);
  const next = nextListed(way, widget, now);
  const [coming] = comingTrains(way, widget, now);
  const turnTo = (first: number): void => onLook({ ...view, p: metroPageFrom(first, total) });
  const away = next !== null && next < total && (next < from || next >= from + trains.length);
  const old = isOldBoard(widget, now);
  return (
    <>
      {total > METRO_PAGE ? (
        <Pager
          worded
          range={range}
          before={{ label: t('widget.timetable.earlier'), ...(from > 0 ? { go: () => turnTo(from - METRO_PAGE) } : {}) }}
          after={{ label: t('widget.timetable.later'), ...(from + trains.length < total ? { go: () => turnTo(from + METRO_PAGE) } : {}) }}
        />
      ) : <Text fz="var(--font-size-md)" fw={600} c="var(--text-primary)" ta="center">{range}</Text>}
      <Box component="ul" role="list" className={styles.trains} aria-label={`${wayText(way, labels)} ${range}`}>
        {trains.map((train, n) => {
          const passed = !old && hasLeft(widget, train, now);
          const note = trainNote(train, labels);
          return (
            <Box component="li" key={from + n} className={styles.train} data-passed={passed || undefined} data-next={train.at === coming?.at || undefined}>
              <Box component="span" className={styles.time}>{trainClock(train.at, labels)}</Box>
              {note && <Box component="span" className={styles.kind}>{` ${note}`}</Box>}
              {passed && <VisuallyHidden component="span">{` ${t('widget.timetable.passed')}`}</VisuallyHidden>}
            </Box>
          );
        })}
      </Box>
      {away && (
        <Box className={styles.press}>
          <AppButton variant="light" size="compact-sm" className={styles.small} onClick={() => onLook({ o: view.o })}>{t('widget.timetable.toNow')}</AppButton>
        </Box>
      )}
    </>
  );
}

export function MetroWay({ way, index, widget, view, now, onLook, labels, t }: MetroWayProps): React.ReactElement {
  const id = useId();
  const open = view.o === index;
  const from = boardFrom(widget, now);
  const coming = comingTrains(way, widget, now);
  const gap = gapText(way, labels);
  const known = [...firstLastTexts(way, labels), ...(way.h ? [headwayText(way.h, labels)] : [])];
  const over = !isOldBoard(widget, now) && wayOver(way, widget, now);

  const face = (
    <>
      <Box component="span" className={styles.toward}>{wayText(way, labels)}</Box>
      <Box component="span" className={styles.facts}>
        {from !== null && coming.length > 0 && <Box component="span" className={styles.coming}>{comingText(coming, from, widget.at, labels)}</Box>}
        {over && <Box component="span" className={styles.coming}>{labels.over}</Box>}
        {known.length > 0 && <Box component="span" className={styles.known}>{known.map((one) => <Box component="span" key={one}>{one}</Box>)}</Box>}
        {gap && (
          <Box component="span" className={styles.gap}>
            <Box component="span" className={styles.gapMark}><TriangleExclamationPoint size={14} aria-hidden /></Box>
            <Box component="span">{gap}</Box>
          </Box>
        )}
      </Box>
      <Box component="span" className={styles.mark}>{way.w && <ChevronDown size={14} aria-hidden />}</Box>
    </>
  );
  return (
    <Box component="li" className={styles.way}>
      {way.w
        ? <UnstyledButton className={styles.face} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => onLook(open ? {} : { o: index })}>{face}</UnstyledButton>
        : <Box className={styles.face}>{face}</Box>}
      {open && way.w && <Box id={id} className={styles.day}><DayTrains widget={widget} view={view} now={now} onLook={onLook} labels={labels} t={t} /></Box>}
    </Box>
  );
}
