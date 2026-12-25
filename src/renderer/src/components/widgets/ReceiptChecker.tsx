import React, { useRef, useState } from 'react';
import { Box, Group, Text } from '@mantine/core';
import { CircleCheck, TriangleExclamationPoint } from 'lucide-react';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { periodsToCheck, type CheckedReceipt, type InvoiceView, type InvoiceWidget } from '../../../../shared/widgets/invoice';
import { receiptVerdict, type InvoiceLabels, type ReceiptVerdict } from '../../../../shared/widgets/invoiceLabels';
import { announce } from '../../store/announcerStore';
import { useInvoiceCheckStore } from '../../store/invoiceCheckStore';
import { AppButton } from '../AppButton';
import { StatusLine } from '../StatusLine';
import { ReceiptInput } from './ReceiptInput';
import styles from './invoice.module.css';

const SHOWN = 5;
const NO_RECEIPTS: readonly CheckedReceipt[] = [];

const Mark = ({ tone }: Pick<ReceiptVerdict, 'tone'>): React.ReactElement | null => {
  if (tone === 'won') return <CircleCheck size={16} color="var(--success-text)" aria-hidden />;
  return tone === 'check' ? <TriangleExclamationPoint size={16} color="var(--warning-text)" aria-hidden /> : null;
};

interface ReceiptCheckerProps {
  widget: InvoiceWidget;
  view: InvoiceView;
  slot: string;
  today: string;
  labels: InvoiceLabels;
  t: (key: string) => string;
}

export function ReceiptChecker({ widget, view, slot, today, labels, t }: ReceiptCheckerProps): React.ReactElement {
  const receipts = useInvoiceCheckStore((s) => s.receipts[slot]) ?? NO_RECEIPTS;
  const [note, setNote] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const tail = useRef<HTMLInputElement>(null);

  const judged = receipts.map((receipt) => ({ receipt, verdict: receiptVerdict(receipt, today, labels) }));
  const matched = (verdicts: typeof judged): number => verdicts.filter(({ verdict }) => verdict.tone === 'won' || verdict.tone === 'check').length;
  const summary = (count: number, hits: number): string => fillTemplate(t('widget.invoice.check.summary'), { count, hits });
  const rows = all ? judged : judged.filter(({ verdict }, index) => index < SHOWN || verdict.tone !== 'none');

  const check = (numbers: string[], bad: string[]): void => {
    setNote(bad.length > 0 ? fillTemplate(t('widget.invoice.check.bad'), { value: bad.join(labels.result.and) }) : null);
    if (numbers.length === 0) return;
    const periods = periodsToCheck(widget, view, today);
    const added = numbers.map((digits) => ({ digits, periods })).reverse();
    useInvoiceCheckStore.getState().add(slot, added);
    const verdicts = added.map((receipt) => ({ receipt, verdict: receiptVerdict(receipt, today, labels) }));
    announce(added.length === 1 ? `${added[0].digits} ${verdicts[0].verdict.lines.join(' ')}` : summary(added.length, matched(verdicts)));
  };
  const short = (n: number): void => setNote(fillTemplate(t('widget.invoice.check.short'), { n }));

  return (
    <Box role="group" aria-label={t('widget.invoice.check.title')} className={styles.checker}>
      <Text fz="var(--font-size-base)" fw={600} c="var(--text-primary)">{t('widget.invoice.check.title')}</Text>
      <Box className={styles.inputs}>
        <ReceiptInput label={t('widget.invoice.check.tail')} length={3} inputRef={tail} onReceipts={check} onShort={short} />
        <ReceiptInput label={t('widget.invoice.check.full')} length={8} onReceipts={check} onShort={short} />
      </Box>
      {note ? <StatusLine tone="warning">{note}</StatusLine> : <Text fz="inherit" c="var(--text-muted)">{t('widget.invoice.check.hint')}</Text>}
      {receipts.length > 0 && (
        <>
          <Group justify="space-between" gap={12} wrap="nowrap" mt={10}>
            <Text component="span" fz="inherit" fw={600} c="var(--text-primary)">{summary(receipts.length, matched(judged))}</Text>
            <AppButton
              variant="subtle"
              color="gray"
              size="compact-sm"
              flex="none"
              className={styles.small}
              onClick={() => {
                useInvoiceCheckStore.getState().clear(slot);
                setNote(null);
                setAll(false);
                tail.current?.focus();
              }}
            >
              {t('widget.invoice.check.clear')}
            </AppButton>
          </Group>
          <Box component="ul" className={styles.receipts} aria-label={t('widget.invoice.check.list')}>
            {rows.map(({ receipt, verdict }) => (
              <Box component="li" key={receipt.digits} className={styles.receipt} data-tone={verdict.tone}>
                <Box component="span" className={styles.receiptMark}><Mark tone={verdict.tone} /></Box>
                <Text component="span" className={styles.receiptNumber}>{receipt.digits}</Text>
                <Box className={styles.receiptWords}>{verdict.lines.map((line) => <Text key={line} fz="inherit" c="inherit">{line}</Text>)}</Box>
              </Box>
            ))}
          </Box>
          {(rows.length < judged.length || all) && judged.length > SHOWN && (
            <AppButton variant="subtle" color="gray" size="compact-sm" className={styles.small} aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? t('widget.invoice.check.fewer') : fillTemplate(t('widget.invoice.check.more'), { count: judged.length })}
            </AppButton>
          )}
        </>
      )}
    </Box>
  );
}
