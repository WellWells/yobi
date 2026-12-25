import React, { useContext, useId, useLayoutEffect, useRef } from 'react';
import { Anchor, Box, Group, Text } from '@mantine/core';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { defaultMetroView, isOldBoard, needsRead, type MetroView, type MetroWidget as Board } from '../../../../shared/widgets/metro';
import { lineText, metroNotes, metroSites, readAtText, stationText, waysByLine } from '../../../../shared/widgets/metroLabels';
import { taipeiNow } from '../../../../shared/widgets/timetable';
import { dayText } from '../../../../shared/widgets/timetableLabels';
import { clipboardApi } from '../../api/electronApi';
import { useNow } from '../../hooks/useNow';
import { useTurnWidget, type WidgetProps } from '../../hooks/useTurnWidget';
import { announce } from '../../store/announcerStore';
import { useWidgetStore } from '../../store/widgetStore';
import { MarkdownLabelsContext } from '../../utils/markdownConfig';
import { AppButton } from '../AppButton';
import { MetroWay } from './MetroWay';
import { WidgetCard } from './WidgetCard';
import { WidgetRead } from './WidgetRead';
import styles from './metro.module.css';

export const MetroWidget = React.memo<WidgetProps<Board>>(({ opened, slot, t }) => {
  const labels = useContext(MarkdownLabelsContext)?.metro;
  const { shown: { widget, view }, look, ask, asked } = useTurnWidget(slot, opened);
  const card = useRef<HTMLDivElement>(null);
  const ids = useId();
  const now = useNow();
  const held = card.current?.contains(document.activeElement) ?? false;
  useLayoutEffect(() => {
    if (held && document.activeElement === document.body) card.current?.focus({ preventScroll: true });
  });
  if (!labels) return null;

  const { day: today } = taipeiNow(now);
  const old = isOldBoard(widget, now);
  const readNow = async (): Promise<void> => {
    if (asked?.state === 'reading') return;
    const read = await ask(widget.q, (found) => {
      const { o } = (useWidgetStore.getState().shown[slot]?.view as MetroView | undefined) ?? view;
      return o !== undefined && found.w[o]?.w ? { o } : defaultMetroView(found);
    });
    if (!read) return;
    announce(readAtText(read, labels));
  };
  const refresh = (
    <AppButton variant="light" size="compact-sm" className={styles.small} aria-disabled={asked?.state === 'reading' || undefined} onClick={() => { void readNow(); }}>
      {t('widget.metro.now')}
    </AppButton>
  );

  return (
    <WidgetCard
      ref={card}
      kind="metro"
      title={stationText(widget, labels)}
      aside={`${labels.title} ${dayText(widget.d, labels, today)}`}
      foot={(
        <>
          {metroNotes(widget, labels).map((note) => <Text key={note} fz="inherit" c="inherit">{note}</Text>)}
          <Group gap="0 14px">
            {metroSites(widget, labels).map(({ name, url }) => (
              <Anchor key={url} href={url} fz="inherit" c="var(--accent-text)" onClick={(event) => { event.preventDefault(); void clipboardApi.openExternalUrl(url); }}>{name}</Anchor>
            ))}
          </Group>
        </>
      )}
    >
      {old && (
        <Box className={styles.press}>
          <Text component="span" fz="inherit">{fillTemplate(t('widget.timetable.old'), { day: dayText(widget.d, labels, today) })}</Text>
          {refresh}
        </Box>
      )}
      {waysByLine(widget).map((ways, group) => (
        <Box key={`${ways[0].way.i} ${ways[0].way.l}`} className={styles.line}>
          <Box id={`${ids}-${group}`} component="span" className={styles.lineName}>{lineText(ways[0].way, widget, labels)}</Box>
          <Box component="ul" role="list" className={styles.ways} aria-labelledby={`${ids}-${group}`}>
            {ways.map(({ way, index }) => (
              <MetroWay
                key={index}
                way={way}
                index={index}
                widget={widget}
                view={view}
                now={now}
                onLook={look}
                labels={labels}
                t={t}
              />
            ))}
          </Box>
        </Box>
      ))}
      {!old && needsRead(widget, now) && <Box className={styles.press}>{refresh}</Box>}
      <WidgetRead asked={asked} onAgain={() => { void readNow(); }} t={t} />
    </WidgetCard>
  );
});
MetroWidget.displayName = 'MetroWidget';
