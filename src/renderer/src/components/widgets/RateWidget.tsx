import React, { useContext, useEffect, useId, useState } from 'react';
import { Box, Text, UnstyledButton, VisuallyHidden } from '@mantine/core';
import { ArrowUpDown, Check } from 'lucide-react';
import { fillTemplate } from '../../../../shared/fillTemplate';
import {
  directionOf, parseAmount, rateFields, rateGoTo, rateQueryOf, refreshRates, tidyAmount, type RateView, type RateWidget as Rates,
} from '../../../../shared/widgets/rate';
import { commonRows, currencyName, itemLine, otherDate, quotedText, rateLine } from '../../../../shared/widgets/rateLabels';
import { taipeiNow } from '../../../../shared/widgets/timetable';
import { useNow } from '../../hooks/useNow';
import { useTurnWidget, type WidgetProps } from '../../hooks/useTurnWidget';
import { announce } from '../../store/announcerStore';
import { MarkdownLabelsContext } from '../../utils/markdownConfig';
import { AppButton } from '../AppButton';
import { AppTextInput } from '../AppTextInput';
import { StatusLine } from '../StatusLine';
import { WidgetCard } from './WidgetCard';
import { WidgetRead } from './WidgetRead';
import styles from './rate.module.css';

export const RateWidget = React.memo<WidgetProps<Rates>>(({ opened, slot, t }) => {
  const labels = useContext(MarkdownLabelsContext)?.rate;
  const { shown: { widget, view }, look, add, asked } = useTurnWidget(slot, opened);
  const [kept, setKept] = useState(0);
  const id = useId();
  const { day: today } = taipeiNow(useNow());
  const [typed, setTyped] = useState(false);
  const said = labels && parseAmount(view.n) !== null ? rateFields(widget, view).map(({ code, text }) => `${text} ${currencyName(code, labels)}`).join(labels.gives) : '';
  useEffect(() => {
    if (!typed || !said) return undefined;
    const wait = setTimeout(() => { announce(said); setTyped(false); }, 900);
    return () => clearTimeout(wait);
  }, [typed, said]);
  if (!labels) return null;

  const item = widget.w[view.i];
  const fields = rateFields(widget, view);
  const { from, to, side } = directionOf(widget, view);
  const amount = parseAmount(view.n);
  const unread = amount === null && view.n.trim() !== '';

  const turnRound = (): void => {
    const { o: turned, ...rest } = view;
    const next: RateView = { ...rest, f: view.f === 0 ? 1 : 0, ...(turned ? {} : { o: 1 }) };
    look(next);
    announce(rateLine(widget, next, labels));
  };
  const refresh = async (): Promise<void> => {
    if (asked?.state === 'reading') return;
    setKept(0);
    let left = 0;
    const now = await add(rateQueryOf(widget), (read, held) => {
      const renewed = refreshRates(held.widget, read);
      left = renewed.kept;
      return { ...held, widget: renewed.widget };
    });
    if (!now) return;
    setKept(left);
    announce(`${rateLine(now.widget, now.view, labels)} ${quotedText(now.widget.w[now.view.i], labels, today)}`);
  };

  return (
    <WidgetCard kind="rate" title={labels.title} aside={quotedText(item, labels, today)} foot={labels.note}>
      {widget.w.length > 1 && (
        <Box component="ul" role="list" className={styles.items} aria-label={t('widget.rate.asked')}>
          {widget.w.map((one, i) => (
            <li key={i}>
              <UnstyledButton className={styles.item} aria-pressed={i === view.i} onClick={() => { if (i !== view.i) look(rateGoTo(widget, view, i)); }}>
                <Box component="span" className={styles.itemMark}>{i === view.i && <Check size={14} aria-hidden />}</Box>
                <Box component="span">
                  {itemLine(one, labels)}
                  {otherDate(one, item, labels, today) && <Text component="span" fz="inherit" fw={400} c="var(--text-muted)" ml={8}>{otherDate(one, item, labels, today)}</Text>}
                </Box>
              </UnstyledButton>
            </li>
          ))}
        </Box>
      )}
      <Box className={styles.body}>
        <Box className={styles.calculator}>
          {fields.map(({ code, side: of, text }, place) => (
            <React.Fragment key={place}>
              {place === 1 && (
                <AppButton variant="subtle" color="gray" size="compact-sm" className={styles.turn} leftSection={<ArrowUpDown size={15} aria-hidden />} onClick={turnRound}>
                  {t('widget.rate.turn')}
                </AppButton>
              )}
              <AppTextInput
                label={`${currencyName(code, labels)} ${code}`}
                value={text}
                inputMode="decimal"
                autoComplete="off"
                maxLength={24}
                numeric
                size="md"
                error={unread && of === view.f}
                aria-describedby={unread && of === view.f ? `${id}-unread` : undefined}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => { setTyped(true); look({ ...view, n: event.currentTarget.value, f: of }); }}
                onBlur={() => { if (of === view.f && amount !== null) look({ ...view, n: tidyAmount(amount) }); }}
              />
            </React.Fragment>
          ))}
          {unread && <Box id={`${id}-unread`} mt={6}><StatusLine tone="warning">{t('widget.rate.unread')}</StatusLine></Box>}
          <Box className={styles.line}>
            <Text component="span" fz="inherit" fw={600} c="var(--text-primary)">{rateLine(widget, view, labels)}</Text>
            <AppButton variant="light" size="compact-sm" className={styles.small} aria-disabled={asked?.state === 'reading' || undefined} onClick={() => { void refresh(); }}>
              {t('widget.rate.refresh')}
            </AppButton>
          </Box>
          <WidgetRead asked={asked} onAgain={() => { void refresh(); }} t={t} />
          {kept > 0 && <Box mt={6}><StatusLine tone="warning">{fillTemplate(t('widget.rate.kept'), { count: kept })}</StatusLine></Box>}
        </Box>
        <Box className={styles.common} role="group" aria-labelledby={`${id}-common`}>
          <VisuallyHidden id={`${id}-common`}>{t('widget.rate.common')}</VisuallyHidden>
          <Box className={styles.commonHead} aria-hidden><span>{currencyName(from, labels)}</span><span>{currencyName(to, labels)}</span></Box>
          {commonRows(widget, view).map((row) => (
            <UnstyledButton
              key={row.amount}
              className={styles.commonRow}
              data-current={(view.f === side && amount === row.amount) || undefined}
              aria-label={`${row.from} ${currencyName(from, labels)}${labels.gives}${row.to} ${currencyName(to, labels)}`}
              onClick={() => { look({ ...view, n: row.from, f: side }); announce(`${row.from} ${currencyName(from, labels)}${labels.gives}${row.to} ${currencyName(to, labels)}`); }}
            >
              <span>{row.from}</span><span>{row.to}</span>
            </UnstyledButton>
          ))}
        </Box>
      </Box>
    </WidgetCard>
  );
});
RateWidget.displayName = 'RateWidget';
