import React from 'react';
import { Box, Button, Group } from '@mantine/core';
import { X } from 'lucide-react';
import { AppTextInput } from '../../components/AppTextInput';
import { useComboRecorder } from '../../shortcuts/useComboRecorder';
import { computerIsMac } from '../../utils/computerPlatform';
import { comboLabel } from '../../../../shared/shortcuts';

export interface HotkeyRecorderProps {
  value: string;
  onChange: (keys: string) => void;
  t: (k: string) => string;
}

export const HotkeyRecorder: React.FC<HotkeyRecorderProps> = ({ value, onChange, t }) => {
  const { recording, draft, start, stop, handleKeyDown } = useComboRecorder({ onCommit: onChange });

  return (
    <Group gap={8} align="flex-end" wrap="nowrap">
      <Box flex={1}>
        <AppTextInput
          readOnly
          label={t('flow.trigger.keys')}
          tone={recording ? 'recording' : 'tertiary'}
          mono
          value={recording ? draft : comboLabel(value, computerIsMac)}
          onKeyDown={handleKeyDown}
          onFocus={start}
          onBlur={stop}
          placeholder={recording ? t('settings.hotkey.recording') : t('flow.trigger.keys.placeholder')}
          size="sm"
        />
      </Box>
      {recording && (
        <Button
          variant="light"
          size="sm"
          leftSection={<X size={13} />}
          onMouseDown={(e) => {
            e.preventDefault();
            stop();
          }}
        >
          {t('settings.hotkey.cancelRecording')}
        </Button>
      )}
    </Group>
  );
};
