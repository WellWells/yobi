import React from 'react';
import { Text } from '@mantine/core';
import { fillTemplate } from '../../../shared/fillTemplate';
import { useI18nStore } from '../store/i18nStore';

export const RecipientNotes: React.FC<{
  tokens: readonly string[];
  unlisted: number;
  everyone?: boolean;
  hint?: string;
  blankHint?: string;
}> = ({ tokens, unlisted, everyone = false, hint, blankHint }) => {
  const t = useI18nStore((s) => s.t);
  return (
    <>
      {unlisted > 0 && (
        <Text fz="xs" c="var(--warning-text)">
          {fillTemplate(t('flow.recipient.unlistedWarning'), { count: String(unlisted) })}
        </Text>
      )}
      {hint && <Text fz="xs" c="var(--text-muted)">{hint}</Text>}
      {tokens.length === 0 && blankHint && <Text fz="xs" c="var(--warning-text)">{blankHint}</Text>}
      {everyone && <Text fz="xs" c="var(--warning-text)">{t('flow.recipient.everyoneNote')}</Text>}
    </>
  );
};
