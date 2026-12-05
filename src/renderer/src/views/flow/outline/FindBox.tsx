import { useEffect, type KeyboardEventHandler, type RefObject } from 'react';
import { ActionIcon, Group, Text, Tooltip } from '@mantine/core';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { AppTextInput } from '../../../components/AppTextInput';
import { announce } from '../../../store/announcerStore';
import { useResolvedCombo } from '../../../store/shortcutStore';
import { isMac } from '../../../utils/keyLabels';
import { comboLabel } from '../../../../../shared/shortcuts';
import { fillTemplate } from '../../../../../shared/fillTemplate';

const ANNOUNCE_DELAY_MS = 300;
const SECTION_WIDTH = 116;

export function findCounter(count: number, current: number, t: (key: string) => string): { shown: string; spoken: string } {
  if (count === 0) return { shown: '', spoken: '' };
  const total = String(count);
  if (current < 0) {
    const text = fillTemplate(t('flow.outline.find.count'), { total });
    return { shown: text, spoken: text };
  }
  return {
    shown: `${current + 1}/${total}`,
    spoken: fillTemplate(t('flow.outline.find.position'), { current: String(current + 1), total }),
  };
}

interface FindBoxProps {
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (value: string) => void;
  onKeyDown: KeyboardEventHandler<HTMLInputElement>;
  count: number;
  current: number;
  noMatch: string;
  onPrevious: () => void;
  onNext: () => void;
  onClear: () => void;
  t: (key: string) => string;
}

export function FindBox({ inputRef, value, onChange, onKeyDown, count, current, noMatch, onPrevious, onNext, onClear, t }: FindBoxProps) {
  const counter = findCounter(count, current, t);
  const nextKeys = comboLabel(useResolvedCombo('flow.findNext'), isMac);
  const previousKeys = comboLabel(useResolvedCombo('flow.findPrevious'), isMac);
  const spoken = counter.spoken || noMatch;

  useEffect(() => {
    if (!spoken) return;
    const timer = window.setTimeout(() => announce(spoken), ANNOUNCE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [spoken]);

  const step = (icon: typeof ChevronUp, label: string, onClick: () => void) => {
    const Icon = icon;
    return (
      <Tooltip label={label} position="bottom">
        <ActionIcon variant="subtle" size="sm" aria-label={label} disabled={count === 0} onClick={onClick}>
          <Icon size={13} />
        </ActionIcon>
      </Tooltip>
    );
  };

  return (
    <AppTextInput
      ref={inputRef}
      size="xs"
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
      onKeyDown={onKeyDown}
      placeholder={t('flow.outline.search')}
      aria-label={t('flow.outline.search')}
      leftSection={<Search size={13} />}
      rightSectionWidth={value ? SECTION_WIDTH : undefined}
      rightSectionPointerEvents="all"
      rightSection={value ? (
        <Group gap={0} wrap="nowrap" justify="flex-end" w="100%" pr={4}>
          <Text data-find-counter="" fz={11} c="var(--text-muted)" px={4} style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
            {counter.shown}
          </Text>
          {step(ChevronUp, fillTemplate(t('flow.outline.find.previous'), { shortcut: previousKeys }), onPrevious)}
          {step(ChevronDown, fillTemplate(t('flow.outline.find.next'), { shortcut: nextKeys }), onNext)}
          <ActionIcon variant="subtle" size="sm" aria-label={t('flow.outline.search.clear')} onClick={onClear}>
            <X size={12} />
          </ActionIcon>
        </Group>
      ) : undefined}
    />
  );
}
