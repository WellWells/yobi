import React from 'react';
import { Checkbox, Stack } from '@mantine/core';
import { shortcutRunnable } from '../../../../../../shared/flowAtComputer';
import type { FlowDefinition } from '../../../../../../shared/types';
import type { YobiApiKeyView } from '../../../../../../shared/yobiApi';
import { Plain } from './parts';

type T = (key: string) => string;

interface Props {
  keyView: YobiApiKeyView;
  flows: FlowDefinition[];
  onChange: (flowId: string, granted: boolean) => void;
  t: T;
}

export const KeyFlows: React.FC<Props> = ({ keyView, flows, onChange, t }) => {
  const runnable = flows.filter(shortcutRunnable);
  const granted = new Set(keyView.flows ?? []);

  return (
    <Stack gap={6} mt={8} data-key-flows="">
      <Plain>{t('settings.phoneKeys.flowsHint')}</Plain>
      {runnable.length === 0 && <Plain>{t('settings.phoneKeys.flowsNone')}</Plain>}
      {runnable.map((flow) => (
        <Checkbox
          key={flow.id}
          size="xs"
          label={flow.name}
          checked={granted.has(flow.id)}
          onChange={(event) => onChange(flow.id, event.currentTarget.checked)}
        />
      ))}
      {runnable.length > 0 && <Plain>{t(keyView.kind === 'program' ? 'settings.phoneKeys.flowsHowProgram' : 'settings.phoneKeys.flowsHowPhone')}</Plain>}
    </Stack>
  );
};
