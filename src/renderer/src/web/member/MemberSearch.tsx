import React, { useCallback, useState } from 'react';
import { Flex, Stack, Text } from '@mantine/core';
import type { PersonConversation } from '../../../../shared/people';
import { ProviderTag } from '../../components/ProviderTag';
import { SearchPalette } from '../../components/SearchPalette';
import rows from '../../components/Sidebar.module.css';
import { useFormatTime } from '../../hooks/useFormatTime';
import { useI18nStore } from '../../store/i18nStore';
import { openConversation } from './memberStore';

interface MemberSearchProps {
  opened: boolean;
  onClose: () => void;
  conversations: PersonConversation[];
}

const keyOf = ({ id }: PersonConversation): string => id;

export function MemberSearch({ opened, onClose, conversations }: MemberSearchProps): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const formatTime = useFormatTime();
  const [query, setQuery] = useState('');
  const words = query.trim().toLowerCase();
  const found = words ? conversations.filter(({ title }) => title.toLowerCase().includes(words)) : conversations;

  const renderRow = useCallback(({ title, provider, at }: PersonConversation, active: boolean) => (
    <Stack gap={3}>
      <Flex align="center" gap={6}>
        {provider && <ProviderTag provider={provider} selected={active} />}
        <Text component="span" fz="var(--font-size-xs)" className={rows.timestamp}>{formatTime(at)}</Text>
      </Flex>
      <Text fz="var(--font-size-sm)" fw={500} truncate c="var(--mantine-color-text)">{title || '...'}</Text>
    </Stack>
  ), [formatTime]);

  return (
    <SearchPalette
      opened={opened}
      onClose={onClose}
      query={query}
      onQueryChange={setQuery}
      items={found}
      getKey={keyOf}
      onSelect={({ id }) => {
        onClose();
        void openConversation(id);
      }}
      placeholder={t('web.member.searchPlaceholder')}
      label={t('sidebar.search.tooltip')}
      emptyLabel={t(words ? 'sidebar.emptyFiltered' : 'web.member.empty')}
      renderRow={renderRow}
    />
  );
}
