import React, { useMemo } from 'react';
import { Box, Stack, Text } from '@mantine/core';
import { SYSTEM_EVENTS } from '../../../../shared/types';
import type { SystemEvent, TriggerConfig } from '../../../../shared/types';
import { resolveSystemEvent, systemEventSupported } from '../../../../shared/flowSystemEvents';
import { SelectDropdown } from '../../components/SelectDropdown';
import { computerPlatform } from '../../utils/computerPlatform';

interface SystemTriggerFieldsProps {
  value: TriggerConfig;
  patch: (p: Partial<TriggerConfig>) => void;
  t: (k: string) => string;
  cardStyle?: React.CSSProperties;
}

export const SystemTriggerFields: React.FC<SystemTriggerFieldsProps> = ({ value, patch, t, cardStyle }) => {
  const event = resolveSystemEvent(value.systemEvent);
  const supported = systemEventSupported(event, computerPlatform);

  const options = useMemo(() => SYSTEM_EVENTS
    .filter((e) => e === event || systemEventSupported(e, computerPlatform))
    .map((e) => ({ value: e, label: t(`flow.trigger.system.${e}`) })), [event, t]);

  return (
    <Box p="sm" style={cardStyle}>
      <Stack gap={4}>
        <SelectDropdown
          aria-label={t('flow.trigger.system')}
          options={options}
          value={event}
          onChange={(v) => patch({ systemEvent: v as SystemEvent })}
          size="sm"
          w={240}
        />
        <Text fz="xs" c="dimmed">{t(`flow.trigger.system.${event}.hint`)}</Text>
        {!supported && (
          <Text fz="xs" c="var(--warning-text)">{t('flow.trigger.system.unsupported')}</Text>
        )}
      </Stack>
    </Box>
  );
};
