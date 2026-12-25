import React, { useEffect, useId, useState } from 'react';
import { Group, Loader, Stack, Text } from '@mantine/core';
import { RefreshCw } from 'lucide-react';
import { AppButton } from '../../components/AppButton';
import { AppTextInput } from '../../components/AppTextInput';
import { SelectDropdown } from '../../components/SelectDropdown';
import { StatusLine } from '../../components/StatusLine';
import { pricePageApi } from '../../api/electronApi';
import { useSeenOnScreen } from '../../hooks/useSeenOnScreen';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { findOption, money, productLinkIn, type PageOption, type PricePagePreview } from '../../../../shared/pricePage';
import { FEED_PREVIEW_DEBOUNCE_MS } from './FeedPreview';

type Shown = Exclude<PricePagePreview, { status: 'cancelled' }> | { status: 'loading' };

function usePricePage(link: string | null, t: (key: string) => string): [Shown | null, () => void] {
  const slot = useId();
  const [shown, setShown] = useState<Shown | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!link) {
      setShown(null);
      return undefined;
    }
    setShown({ status: 'loading' });
    let current = true;
    let sent = false;
    const timer = setTimeout(() => {
      sent = true;
      void pricePageApi.preview({ link, slot }).then((result) => {
        if (current && result.status !== 'cancelled') setShown(result);
      }, () => {
        if (current) setShown({ status: 'error', message: fillTemplate(t('flow.error.pricePageUnreadable'), { store: new URL(link).hostname }) });
      });
    }, FEED_PREVIEW_DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
      if (sent) void pricePageApi.cancelPreview(slot);
    };
  }, [link, slot, attempt]);
  return [shown, () => setAttempt((n) => n + 1)];
}

export interface PriceOptionFieldProps {
  query: string;
  value: string;
  onChange: (value: string) => void;
  label: string;
  hint?: string;
  t: (key: string) => string;
}

export const PriceOptionField: React.FC<PriceOptionFieldProps> = ({ query, value, onChange, label, hint, t }) => {
  const [boxRef, onScreen] = useSeenOnScreen();
  const link = query.includes('{{') ? null : productLinkIn(query);
  const [shown, readAgain] = usePricePage(onScreen ? link : null, t);
  const page = shown?.status === 'ok' ? shown : null;
  const isVariable = value.includes('{{');
  const chosen = page ? findOption(page.options, value) : undefined;
  const names = (page?.options ?? []).map((option) => option.label).filter(Boolean).join(t('common.listSeparator'));

  const priceOf = (option: PageOption): string => {
    if (option.stock === 'out') return t('flow.product.soldOut');
    return option.price === null ? t('flow.skill.price_search.page.noPrice') : money(option.price);
  };
  const missing = (): string | undefined => {
    if (!page || !value.trim() || isVariable || chosen) return undefined;
    return names
      ? fillTemplate(t('flow.error.pricePageOptionGone'), { option: value.trim(), options: names })
      : fillTemplate(t('flow.error.pricePageNoOptions'), { option: value.trim() });
  };
  const error = missing();
  const isChoice = page !== null && page.options.length > 1 && !isVariable;
  const isSettled = shown?.status === 'loading' || (page !== null && page.options.length === 1 && !error && !isVariable);

  return (
    <Stack gap={6} ref={boxRef}>
      {shown?.status === 'loading' && (
        <Group gap={6} wrap="nowrap">
          <Loader size={12} />
          <Text fz="xs" c="dimmed">{t('flow.skill.price_search.page.loading')}</Text>
        </Group>
      )}
      {shown?.status === 'error' && (
        <Stack gap={4}>
          <StatusLine tone="error">{shown.message}</StatusLine>
          <AppButton variant="light" size="compact-xs" leftSection={<RefreshCw size={12} />} onClick={readAgain} style={{ alignSelf: 'flex-start' }}>
            {t('flow.skill.price_search.page.retry')}
          </AppButton>
        </Stack>
      )}
      {page && (
        <StatusLine tone="success">
          {[page.title, page.store, ...(page.options.length === 1 ? [page.options[0].label, priceOf(page.options[0])] : [])].filter(Boolean).join('｜')}
        </StatusLine>
      )}
      {isChoice && (
        <SelectDropdown
          label={label}
          placeholder={t('flow.skill.price_search.variant.pick')}
          options={page.options.map((option) => ({ value: option.label, label: `${option.label}｜${priceOf(option)}` }))}
          value={chosen?.label ?? null}
          onChange={onChange}
          error={error}
          size="sm"
        />
      )}
      {!isChoice && !isSettled && (
        <AppTextInput
          label={label}
          placeholder={t('flow.skill.price_search.variant.placeholder')}
          value={value}
          onChange={(e) => onChange(e.currentTarget.value)}
          error={error}
          size="sm"
        />
      )}
      {!page && !isSettled && hint && <Text fz="xs" c="dimmed">{hint}</Text>}
      {isChoice && !value.trim() && <Text fz="xs" c="dimmed">{t('flow.skill.price_search.variant.required')}</Text>}
      {page && !names && <Text fz="xs" c="dimmed">{t('flow.skill.price_search.page.single')}</Text>}
      {page && names && page.options.some((option) => !option.stock) && <Text fz="xs" c="dimmed">{t('flow.skill.price_search.page.noStock')}</Text>}
    </Stack>
  );
};
