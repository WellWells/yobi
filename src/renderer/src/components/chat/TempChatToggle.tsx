import React from 'react';
import { ActionIcon, Tooltip } from '@mantine/core';
import { Ghost } from 'lucide-react';
import { useAppStore } from '../../store/appStore';
import { useI18nStore } from '../../store/i18nStore';
import { tempChatApi } from '../../api/electronApi';
import { comboLabel } from '../../../../shared/shortcuts';
import { isMac } from '../../utils/keyLabels';
import { useResolvedCombo } from '../../store/shortcutStore';
import { ROUND_FILL, useToolbarButtonLook } from '../PanelToolbar';

export const TempChatToggle: React.FC = () => {
  const { round, box, icon } = useToolbarButtonLook();
  const tempChatMode = useAppStore((s) => s.tempChatMode);
  const t = useI18nStore((s) => s.t);
  const hint = comboLabel(useResolvedCombo('app.tempChat'), isMac);
  const action = t(tempChatMode ? 'chat.tempMode.disable' : 'chat.tempMode.enable');
  const label = hint ? `${action} (${hint})` : action;

  return (
    <Tooltip label={label} position="bottom">
      <ActionIcon
        onClick={() => { void tempChatApi.setMode(!tempChatMode); }}
        aria-label={label}
        variant={tempChatMode ? 'light' : 'default'}
        {...(round && !tempChatMode ? ROUND_FILL : {})}
        size={round ? box : 'md'}
        radius="xl"
      >
        <Ghost size={icon} />
      </ActionIcon>
    </Tooltip>
  );
};
