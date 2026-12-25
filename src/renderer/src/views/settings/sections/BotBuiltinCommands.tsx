import React from 'react';
import { Box, Stack, Text } from '@mantine/core';
import { useShallow } from 'zustand/react/shallow';
import { Search } from 'lucide-react';
import {
  BOT_BUILTIN_COMMAND_KEYS,
  DEFAULT_BUILTIN_COMMANDS,
  isModelUrlHidden,
} from '../../../../../shared/types';
import type {
  BotBuiltinCommand,
  BotBuiltinCommandKey,
  BotBuiltinCommands as BuiltinCommandsConfig,
} from '../../../../../shared/types';
import { useHandheld } from '../../../hooks/useHandheld';
import { SelectDropdown, SettingRow } from '../components';
import { PROVIDER_DROPDOWN_MAX_HEIGHT, providerSectionsToSelectData } from '../../../config/models';
import { useProviderModels } from '../../../hooks/useProviderModels';
import { selectHiddenSources, useAppStore } from '../../../store/appStore';
import { whoCanUseBuiltin, whoCanUseText } from './botPermissionsView';
import type { BotRoster } from './botPermissionsView';
import { BotAccessCaption } from './BotAccessCaption';
import { BotCommandRow, CommandField } from './BotCommandRow';

const BUILTIN_ICONS: Record<BotBuiltinCommandKey, React.FC<{ size?: number }>> = {
  search: Search,
};

interface Props {
  builtinCommands: BuiltinCommandsConfig;
  busy: boolean;
  onUpdate: (key: BotBuiltinCommandKey, patch: Partial<BotBuiltinCommand>) => void;
  roster: BotRoster;
  t: (key: string) => string;
}

interface RowProps {
  commandKey: BotBuiltinCommandKey;
  cfg: BotBuiltinCommand;
  busy: boolean;
  onUpdate: (key: BotBuiltinCommandKey, patch: Partial<BotBuiltinCommand>) => void;
  roster: BotRoster;
  t: (key: string) => string;
}

const BuiltinCommandRow: React.FC<RowProps> = ({ commandKey, cfg, busy, onUpdate, roster, t }) => {
  const handheld = useHandheld();
  const hidden = useAppStore(useShallow(selectHiddenSources));
  const targetHidden = cfg.targetUrl !== '' && isModelUrlHidden(cfg.targetUrl, hidden);
  const { sections, allModels } = useProviderModels(targetHidden ? '' : cfg.targetUrl);
  const options = [
    { value: '', label: t('settings.bot.builtin.modelAppDefault') },
    ...providerSectionsToSelectData(sections),
  ];
  const known = !targetHidden
    && (cfg.targetUrl === '' || allModels.some((model) => model.url === cfg.targetUrl));

  const name = t(`settings.bot.builtin.${commandKey}.label`);
  const modelLabel = t('settings.bot.builtin.modelLabel');
  const hint = t(`settings.bot.builtin.${commandKey}.hint`);
  const audience = whoCanUseText(whoCanUseBuiltin(roster, commandKey), 'command', t);

  const row = (
    <BotCommandRow
      icon={BUILTIN_ICONS[commandKey]}
      name={name}
      command={(
        <CommandField
          name={name}
          command={cfg.command}
          fallback={DEFAULT_BUILTIN_COMMANDS[commandKey]}
          disabled={busy || !cfg.enabled}
          onSave={(command) => onUpdate(commandKey, { command })}
          t={t}
        />
      )}
      enabled={cfg.enabled}
      busy={busy}
      onToggle={(enabled) => onUpdate(commandKey, { enabled })}
    />
  );
  const model = (
    <SelectDropdown
      aria-label={modelLabel}
      value={known ? cfg.targetUrl : ''}
      options={options}
      onChange={(v) => onUpdate(commandKey, { targetUrl: v })}
      disabled={busy}
      maxDropdownHeight={PROVIDER_DROPDOWN_MAX_HEIGHT}
    />
  );

  if (handheld) {
    return (
      <>
        {row}
        {cfg.enabled && (
          <>
            <SettingRow label={modelLabel} hint={hint} control={model} />
            <Box data-setting="field"><BotAccessCaption text={audience} /></Box>
          </>
        )}
      </>
    );
  }
  return (
    <Stack gap={6}>
      {row}
      {cfg.enabled && (
        <Box pl={22} style={{ borderLeft: '2px solid var(--mantine-color-default-border)' }} ml={6}>
          <Text fz="var(--font-size-sm)" fw={600} c="var(--mantine-color-default-color)" mb={4}>{modelLabel}</Text>
          {model}
          <Text fz="var(--font-size-sm)" c="dimmed" lh={1.6} mt={4}>{hint}</Text>
          <BotAccessCaption mt={4} text={audience} />
        </Box>
      )}
    </Stack>
  );
};

export const BotBuiltinCommands: React.FC<Props> = ({
  builtinCommands, busy, onUpdate, roster, t,
}) => {
  return (
    <Stack gap={12}>
      {BOT_BUILTIN_COMMAND_KEYS.map((key) => (
        <BuiltinCommandRow
          key={key}
          commandKey={key}
          cfg={builtinCommands[key]}
          busy={busy}
          onUpdate={onUpdate}
          roster={roster}
          t={t}
        />
      ))}
    </Stack>
  );
};
