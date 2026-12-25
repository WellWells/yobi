import React, { useCallback, useEffect, useState } from 'react';
import { Stack } from '@mantine/core';
import { AppTextInput, FitSelectDropdown, SectionCard, SettingField, SettingRow } from '../components';
import { composerEditorApi } from '../../../api/electronApi';
import { useResolvedCombo } from '../../../store/shortcutStore';
import { comboLabel } from '../../../../../shared/shortcuts';
import { isComposingKey } from '../../../utils/imeKeys';
import { computerIsMac, computerPlatform } from '../../../utils/computerPlatform';
import { AtComputer } from '../../../components/AtComputer';
import type { ExternalEditorSettings } from '../../../../../shared/types';
import { fillTemplate } from '../../../../../shared/fillTemplate';

interface Props {
  t: (key: string) => string;
  visible: boolean;
  sectionGap: number;
}

const SYSTEM_EDITOR_KEY = computerPlatform === 'win32'
  ? 'settings.editor.system.win'
  : computerPlatform === 'darwin' ? 'settings.editor.system.mac' : 'settings.editor.system.linux';

export function editorOptions(
  settings: ExternalEditorSettings,
  t: (key: string) => string,
): { value: string; label: string }[] {
  const systemLabel = t(SYSTEM_EDITOR_KEY);
  return [
    { value: '', label: fillTemplate(t('settings.editor.auto'), { editor: settings.autoName ?? systemLabel }) },
    { value: 'system', label: systemLabel },
    ...settings.editors.map((editor) => ({ value: editor.id, label: editor.label })),
    { value: 'custom', label: t('settings.editor.custom') },
  ];
}

export const ExternalEditorSetting: React.FC<Props> = ({ t, visible, sectionGap }) => {
  const [settings, setSettings] = useState<ExternalEditorSettings | null>(null);
  const [command, setCommand] = useState('');
  const shortcut = comboLabel(useResolvedCombo('chat.externalEditor'), computerIsMac);

  const load = useCallback(async (): Promise<void> => {
    const next = await composerEditorApi.getSettings();
    setSettings(next);
    setCommand(next.command);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = useCallback(async (choice: string, nextCommand: string): Promise<void> => {
    const next = await composerEditorApi.setSettings({ choice, command: nextCommand });
    setSettings(next);
    setCommand(next.command);
  }, []);

  if (!settings) return null;

  return (
    <SectionCard style={{ marginBottom: sectionGap, display: visible ? 'block' : 'none' }}>
      {}
      <Stack gap={14}>
        <SettingRow
          label={t('settings.editor.title')}
          hint={fillTemplate(t('settings.editor.hint'), { shortcut })}
          control={(
            <AtComputer>
              <FitSelectDropdown
                aria-label={t('settings.editor.title')}
                value={settings.choice}
                options={editorOptions(settings, t)}
                onDropdownOpen={() => { void load(); }}
                onChange={(choice) => { void save(choice, command); }}
              />
            </AtComputer>
          )}
        />
        {settings.choice === 'custom' && (
          <SettingField
            label={t('settings.editor.command.label')}
            hint={t('settings.editor.command.hint')}
          >
            <AtComputer>
              <AppTextInput
                value={command}
                mono
                tone="body"
                placeholder={t('settings.editor.command.placeholder')}
                onChange={(event) => setCommand(event.target.value)}
                onBlur={() => { if (command.trim() !== settings.command) void save('custom', command); }}
                onKeyDown={(event) => { if (event.key === 'Enter' && !isComposingKey(event.nativeEvent)) event.currentTarget.blur(); }}
              />
            </AtComputer>
          </SettingField>
        )}
      </Stack>
    </SectionCard>
  );
};
