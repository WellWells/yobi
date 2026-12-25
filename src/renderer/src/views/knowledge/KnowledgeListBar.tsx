import React from 'react';
import { Group, Stack, Text } from '@mantine/core';
import { AiModelMenu } from '../../components/AiModelMenu';
import { AppButton } from '../../components/AppButton';
import { AppSegmentedControl } from '../../components/AppSegmentedControl';
import { ToolbarSearchInput } from '../../components/PanelToolbar';
import { SelectDropdown } from '../../components/SelectDropdown';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { KB_PHONE_SORTS, phoneSortOf } from './knowledgeColumns';
import type { KbPhoneSort, KbSort } from './knowledgeColumns';
import styles from './KnowledgeFileList.module.css';

type Translate = (key: string) => string;

interface KnowledgeListBarProps {
  query: string;
  onQuery: (query: string) => void;
  inContent: boolean;
  onInContent: (inContent: boolean) => void;
  count: number;
  sort: KbSort;
  onSort: (sort: KbSort) => void;
  picked: number | null;
  onSelecting: (selecting: boolean) => void;
  onSelectAll: (all: boolean) => void;
  t: Translate;
}

export const KnowledgeListBar: React.FC<KnowledgeListBarProps> = ({
  query, onQuery, inContent, onInContent, count, sort, onSort, picked, onSelecting, onSelectAll, t,
}) => (
  <Stack gap={8} style={{ flexShrink: 0 }}>
    {picked === null && (
      <ToolbarSearchInput large flex="none" value={query} onChange={onQuery} placeholder={t('kb.list.search')} clearLabel={t('kb.page.filterClear')} />
    )}
    {picked === null && query.trim() !== '' && (
      <AppSegmentedControl
        quiet
        value={inContent ? 'content' : 'name'}
        onChange={(value) => onInContent(value === 'content')}
        options={[{ value: 'name', label: t('kb.list.inName') }, { value: 'content', label: t('kb.list.inContent') }]}
      />
    )}
    {picked !== null ? (
      <Group gap={8} wrap="nowrap" justify="space-between" mih={44}>
        <AppButton variant="subtle" px={0} className={styles.word} onClick={() => onSelecting(false)}>{t('kb.page.cancel')}</AppButton>
        <Text fw={600} fz="var(--reading-size)" className="tabular-nums">{fillTemplate(t('selection.count'), { count: String(picked) })}</Text>
        <AppButton variant="subtle" px={0} className={styles.word} disabled={count === 0} onClick={() => onSelectAll(picked < count)}>
          {t(count > 0 && picked === count ? 'kb.list.selectNone' : 'selection.selectAll')}
        </AppButton>
      </Group>
    ) : count > 0 && !(inContent && query.trim()) && (
      <Group data-setting="row" gap={8} wrap="nowrap" mih={44}>
        <Text fz="var(--font-size-sm)" c="var(--text-muted)" className="tabular-nums" flex={1} miw={0}>
          {fillTemplate(t('kb.search.count'), { count: String(count) })}
        </Text>
        <SelectDropdown
          aria-label={t('kb.list.sort')}
          placeholder={t('kb.list.sort')}
          value={phoneSortOf(sort)}
          options={(Object.keys(KB_PHONE_SORTS) as KbPhoneSort[]).map((value) => ({ value, label: t(`kb.list.sort.${value}`) }))}
          onChange={(value) => onSort(KB_PHONE_SORTS[value as KbPhoneSort])}
        />
        <AppButton variant="subtle" px={0} className={styles.word} disabled={count === 0} onClick={() => onSelecting(true)}>{t('kb.list.select')}</AppButton>
      </Group>
    )}
  </Stack>
);

interface KnowledgePickedBarProps {
  count: number;
  analyzing: boolean;
  onAsk: () => void;
  onAnalyze: (model: string) => void;
  onCancel: () => void;
  onDelete?: () => void;
  t: Translate;
}

export const KnowledgePickedBar: React.FC<KnowledgePickedBarProps> = ({ count, analyzing, onAsk, onAnalyze, onCancel, onDelete, t }) => {
  const vars = { count: String(count) };
  return (
    <Group gap={8} wrap="nowrap" style={{ flexShrink: 0 }}>
      <AppButton radius="xl" px="sm" flex={1} miw={0} disabled={count === 0} onClick={onAsk}>
        {count === 0 ? t('kb.page.askSelected') : fillTemplate(t('kb.menu.askMany'), vars)}
      </AppButton>
      {analyzing ? (
        <AppButton variant="default" radius="xl" px="sm" onClick={onCancel}>{t('kb.analyze.cancel')}</AppButton>
      ) : (
        <AiModelMenu menuLabel={fillTemplate(t('kb.analyze.menu'), vars)} onPick={onAnalyze} disabled={count === 0} position="top-end">
          <AppButton variant="default" radius="xl" px="sm" disabled={count === 0}>{t('kb.analyze.action')}</AppButton>
        </AiModelMenu>
      )}
      {onDelete && <AppButton variant="subtle" color="red" px="sm" disabled={count === 0} onClick={onDelete}>{t('kb.page.delete')}</AppButton>}
    </Group>
  );
};
