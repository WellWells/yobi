import React, { useId, useState } from 'react';
import { Box, Group, Text } from '@mantine/core';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { AlmanacEntry } from '../../../../shared/widgets/almanac';
import { dateText, dayTexts, pickedDayText, type AlmanacLabels } from '../../../../shared/widgets/almanacLabels';
import { AppButton } from '../AppButton';
import styles from './almanac.module.css';

const Row: React.FC<{ label: string; tone?: 'yi' | 'ji'; children: React.ReactNode }> = ({ label, tone, children }) => (
  <Box className={styles.row}>
    <Box component="dt" className={tone && styles.choice} data-tone={tone}>{label}</Box>
    <Box component="dd">{children}</Box>
  </Box>
);

const Words: React.FC<{ words: readonly string[]; tone: 'yi' | 'ji' }> = ({ words, tone }) => (
  <Box component="ul" className={styles.words}>
    {words.map((word) => <Box component="li" key={word} className={styles.word} data-tone={tone}>{word}</Box>)}
  </Box>
);

export function AlmanacDay({ date, entry, labels, t, onAsk }: {
  date: string; entry: AlmanacEntry; labels: AlmanacLabels; t: (key: string) => string;
  onAsk?: (said: string) => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const id = useId();
  const day = dayTexts(entry, labels);
  return (
    <Box>
      <Text className={styles.date}>{dateText(date, labels)}</Text>
      <Box className={styles.lunarDate}>
        <Box component="span">{day.lunar}</Box>
        {day.festival && <Box component="span" className={styles.festival}>{day.festival}</Box>}
      </Box>
      <Box className={styles.facts}>
        {[day.pillars, day.term, day.type].map((fact) => <Box component="span" key={fact}>{fact}</Box>)}
      </Box>
      <Box component="dl" className={styles.rows} id={id}>
        <Row label={labels.yi} tone="yi">
          {day.yi.length > 0 ? <Words words={day.yi} tone="yi" /> : labels.none}
          {day.wholeDay && <Text fz="inherit" c="var(--warning-text)" mt={6}>{day.wholeDay}</Text>}
        </Row>
        <Row label={labels.ji} tone="ji">{day.ji.length > 0 ? <Words words={day.ji} tone="ji" /> : day.jiNone}</Row>
        <Row label={labels.clash}>{day.clash}</Row>
        <Row label={labels.evil}>{day.evil}</Row>
        <Row label={labels.hours}>
          <Box className={styles.hours}>
            {day.hours.map(({ name, clock }) => (
              <Box component="span" key={name} className={styles.hour}>{name}<Box component="span" className={styles.clock}>{clock}</Box></Box>
            ))}
          </Box>
        </Row>
        {open && day.details.map(({ label, text }) => <Row key={label} label={label}>{text}</Row>)}
      </Box>
      <AppButton
        variant="subtle"
        color="gray"
        size="compact-sm"
        className={styles.more}
        aria-expanded={open}
        aria-controls={id}
        rightSection={open ? <ChevronUp size={15} aria-hidden /> : <ChevronDown size={15} aria-hidden />}
        onClick={() => setOpen(!open)}
      >
        {open ? t('widget.almanac.less') : t('widget.almanac.more')}
      </AppButton>
      {onAsk && (
        <Group mt={8}>
          <AppButton variant="light" size="compact-sm" className={styles.pick} onClick={() => onAsk(pickedDayText(date, entry, labels))}>{t('widget.almanac.pick')}</AppButton>
        </Group>
      )}
    </Box>
  );
}
