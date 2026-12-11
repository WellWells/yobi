import React from 'react';
import { MonitorDown } from 'lucide-react';
import { AppButton } from '../AppButton';
import { useAppStore } from '../../store/appStore';
import { useYtdlToolsState, ytdlToolsUsable } from '../../store/ytdlToolsStore';

interface Props {
  t: (key: string) => string;
  mt?: number;
}

export const DownloadToolsLink: React.FC<Props> = ({ t, mt }) => {
  const state = useYtdlToolsState();
  if (!state || ytdlToolsUsable(state)) return null;
  return (
    <AppButton
      variant="light"
      size="compact-sm"
      mt={mt}
      leftSection={<MonitorDown size={14} />}
      onClick={() => useAppStore.getState().openSettingsCategory('links')}
      style={{ flexShrink: 0 }}
      data-find-omit
    >
      {t('ytdl.tools.openSettings')}
    </AppButton>
  );
};
