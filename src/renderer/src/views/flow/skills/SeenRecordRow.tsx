import React, { useCallback, useEffect, useState } from 'react';
import { Group, Stack, Text, Tooltip } from '@mantine/core';
import { AppButton } from '../../../components/AppButton';
import { ipcEvents } from '../../../api/electronApi';

export interface SeenRecordApi {
  hasCheckpoint: (stepId: string) => Promise<boolean>;
  clearCheckpoint: (stepId: string) => Promise<boolean>;
}

export function useSeenRecord(stepId: string, api: SeenRecordApi): [boolean, () => Promise<void>] {
  const [has, setHas] = useState(false);
  useEffect(() => {
    let alive = true;
    const read = (): void => {
      void api.hasCheckpoint(stepId).then((value) => {
        if (alive) setHas(value);
      }, () => {});
    };
    read();
    const unsubscribe = ipcEvents.onFlowExecutionEnded(read);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [stepId, api]);
  const clear = useCallback(async () => {
    await api.clearCheckpoint(stepId);
    setHas(false);
  }, [stepId, api]);
  return [has, clear];
}

export interface SeenRecordRowProps {
  has: boolean;
  onClear: () => void;
  label: string;
  clearLabel: string;
  clearHint: string;
  reseedNotice?: string;
}

export const SeenRecordRow: React.FC<SeenRecordRowProps> = ({ has, onClear, label, clearLabel, clearHint, reseedNotice }) => {
  if (!has) return null;
  return (
    <Stack gap={2} data-seen-record="">
      <Group gap="xs" justify="space-between" wrap="nowrap">
        <Text fz="xs" c="var(--text-muted)">{label}</Text>
        <Tooltip label={clearHint} multiline maw={280}>
          <AppButton variant="subtle" size="compact-xs" onClick={onClear} style={{ flexShrink: 0 }}>
            {clearLabel}
          </AppButton>
        </Tooltip>
      </Group>
      {reseedNotice && <Text fz="xs" c="var(--text-muted)" data-seen-reseed="">{reseedNotice}</Text>}
    </Stack>
  );
};
