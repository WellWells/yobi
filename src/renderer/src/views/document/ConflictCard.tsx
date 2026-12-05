import React from 'react';
import { Alert, Group, Stack, Text } from '@mantine/core';
import { TriangleExclamationPoint } from 'lucide-react';
import type { NotionConflictView } from '../../../../shared/notion/notionSyncTypes';
import { AppButton } from '../../components/AppButton';
import { RenderedDiff } from '../../components/chat/RenderedDiff';

interface ConflictCardProps {
  conflict: NotionConflictView;
  disabled: boolean;
  onResolve: (key: string, choice: 'mine' | 'theirs') => void;
  onEdit: (conflict: NotionConflictView) => void;
  t: (key: string) => string;
}

export const ConflictCard: React.FC<ConflictCardProps> = ({ conflict, disabled, onResolve, onEdit, t }) => {
  const theirs = conflict.remote.join('\n');
  const mine = conflict.local.join('\n');

  return (
    <Alert
      color="var(--mantine-color-warning)"
      variant="light"
      icon={<TriangleExclamationPoint size={16} />}
      title={t('notion.conflict.title')}
      data-selection-ignore
      data-find-omit
    >
      <Text fz="var(--font-size-sm)" mb={8}>{t('notion.conflict.body')}</Text>
      {}
      <Stack gap={4}>
        <RenderedDiff
          before={theirs}
          after={mine}
          beforeLabel={t('notion.conflict.theirs')}
          afterLabel={t('notion.conflict.mine')}
          srRemoved={t('notion.conflict.srTheirs')}
          srAdded={t('notion.conflict.srMine')}
        />
        {!theirs && <Text fz="var(--font-size-sm)" c="var(--text-muted)">{t('notion.conflict.theirsDeleted')}</Text>}
        {!mine && <Text fz="var(--font-size-sm)" c="var(--text-muted)">{t('notion.conflict.mineDeleted')}</Text>}
      </Stack>
      <Group gap={8} mt={10}>
        <AppButton size="compact-sm" variant="default" disabled={disabled} onClick={() => onResolve(conflict.key, 'theirs')}>
          {t('notion.conflict.useTheirs')}
        </AppButton>
        <AppButton size="compact-sm" variant="light" disabled={disabled} onClick={() => onResolve(conflict.key, 'mine')}>
          {t('notion.conflict.useMine')}
        </AppButton>
        {mine && (
          <AppButton size="compact-sm" variant="subtle" disabled={disabled} onClick={() => onEdit(conflict)}>
            {t('notion.conflict.edit')}
          </AppButton>
        )}
      </Group>
    </Alert>
  );
};
