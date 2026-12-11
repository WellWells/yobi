import React from 'react';
import { Alert, Group, Text, Tooltip } from '@mantine/core';
import { RotateCcw, TriangleExclamationPoint } from 'lucide-react';
import { AppButton } from '../AppButton';

interface FailedTurnNoticeProps {
  error: string;
  t: (key: string) => string;
  onRetry?: () => void;
  blockedReason?: string | null;
  action?: React.ReactNode;
}

export const FailedTurnNotice = React.memo<FailedTurnNoticeProps>(({ error, t, onRetry, blockedReason = null, action }) => {
  const retryLabel = t('chat.failed.retry');
  return (
    <Alert color="var(--mantine-color-error)" variant="light" icon={<TriangleExclamationPoint size={16} />} py={8}>
      <Group justify="space-between" align="center" wrap="nowrap" gap={12}>
        <Text fz="var(--font-size-sm)" flex={1} style={{ wordBreak: 'break-word' }} data-find-scope>
          {error || t('chat.failed.noReason')}
        </Text>
        {action}
        {onRetry && (
          <Tooltip label={blockedReason} disabled={blockedReason === null}>
            <AppButton
              size="compact-sm"
              variant="default"
              leftSection={<RotateCcw size={14} />}
              data-disabled={blockedReason !== null || undefined}
              aria-disabled={blockedReason !== null || undefined}
              onClick={() => { if (blockedReason === null) onRetry(); }}
              style={{ flexShrink: 0 }}
              data-find-omit
            >
              {retryLabel}
            </AppButton>
          </Tooltip>
        )}
      </Group>
    </Alert>
  );
});

FailedTurnNotice.displayName = 'FailedTurnNotice';
