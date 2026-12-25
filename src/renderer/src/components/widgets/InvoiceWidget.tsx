import React, { useContext, useRef } from 'react';
import { Anchor, Box, Group, Text } from '@mantine/core';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { claimState, invoicePeriodOf, invoiceSource, nextDrawDate, nextPeriod, type InvoiceWidget as Invoice } from '../../../../shared/widgets/invoice';
import { claimText, invoiceNotes, periodName, slashDate } from '../../../../shared/widgets/invoiceLabels';
import { taipeiNow } from '../../../../shared/widgets/timetable';
import { clipboardApi } from '../../api/electronApi';
import { useNow } from '../../hooks/useNow';
import { useTurnWidget, type WidgetProps } from '../../hooks/useTurnWidget';
import { announce } from '../../store/announcerStore';
import { MarkdownLabelsContext } from '../../utils/markdownConfig';
import { AppButton } from '../AppButton';
import { InvoiceTable } from './InvoiceTable';
import { Pager } from './Pager';
import { ReceiptChecker } from './ReceiptChecker';
import { WidgetCard } from './WidgetCard';
import { WidgetRead } from './WidgetRead';
import styles from './invoice.module.css';

export const InvoiceWidget = React.memo<WidgetProps<Invoice>>(({ opened, slot, t }) => {
  const labels = useContext(MarkdownLabelsContext)?.invoice;
  const { shown: { widget, view }, look, ask, asked } = useTurnWidget(slot, opened);
  const card = useRef<HTMLDivElement>(null);
  const { day: today } = taipeiNow(useNow());
  if (!labels) return null;

  const period = invoicePeriodOf(widget, view);
  const at = widget.w.indexOf(period);
  const name = periodName(period.p, labels);
  const turnTo = (index: number): (() => void) | undefined => (index < 0 || index >= widget.w.length ? undefined : () => look({ p: widget.w[index].p }));
  const state = claimState(period, today);

  const missing = ({ w, r }: Invoice): string | null => {
    const due = nextDrawDate(w[0].p);
    if (today < due) return null;
    const said = taipeiNow(r).day < due ? t('widget.invoice.later.drawn') : t('widget.invoice.later.waiting');
    return fillTemplate(said, { period: periodName(nextPeriod(w[0].p), labels), date: slashDate(due) });
  };
  const later = missing(widget);
  const readNewest = async (): Promise<void> => {
    if (asked?.state === 'reading') return;
    const read = await ask({ k: 'invoice' });
    if (!read) return;
    announce(missing(read) ?? periodName(read.w[read.i].p, labels));
    if (document.activeElement === document.body) card.current?.focus();
  };

  return (
    <WidgetCard
      ref={card}
      kind="invoice"
      title={labels.title}
      foot={(
        <>
          {invoiceNotes(period, labels).map((note) => <Text key={note} fz="inherit" c="inherit">{note}</Text>)}
          <Anchor href={invoiceSource(period.p)} fz="inherit" c="var(--accent-text)" onClick={(event) => { event.preventDefault(); void clipboardApi.openExternalUrl(invoiceSource(period.p)); }}>
            {labels.source}
          </Anchor>
        </>
      )}
    >
      <Pager range={name} before={{ label: t('widget.invoice.older'), go: turnTo(at + 1) }} after={{ label: t('widget.invoice.newer'), go: turnTo(at - 1) }} />
      <Box className={styles.claim}>
        <Box component="span">{claimText(period, labels)}</Box>
        <Box component="span" data-state={state}>{t(`widget.invoice.state.${state}`)}</Box>
      </Box>
      {later && (
        <Group gap="4px 10px" mt={8} justify="center">
          <Text component="span" fz="inherit">{later}</Text>
          <AppButton variant="light" size="compact-sm" className={styles.small} aria-disabled={asked?.state === 'reading' || undefined} onClick={() => { void readNewest(); }}>
            {t('widget.invoice.later.button')}
          </AppButton>
        </Group>
      )}
      <WidgetRead asked={asked} onAgain={() => { void readNewest(); }} t={t} />
      <ReceiptChecker widget={widget} view={view} slot={slot} today={today} labels={labels} t={t} />
      <InvoiceTable period={period} name={name} labels={labels} />
    </WidgetCard>
  );
});
InvoiceWidget.displayName = 'InvoiceWidget';
