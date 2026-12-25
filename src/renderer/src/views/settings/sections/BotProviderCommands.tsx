import React from 'react';
import { Box, Stack, Text } from '@mantine/core';
import { KeyRound, Layers } from 'lucide-react';
import {
  DEFAULT_PROVIDER_COMMANDS,
  PROVIDERS,
  PROVIDER_LABELS,
  PROVIDER_URLS,
} from '../../../../../shared/types';
import type {
  BotByokCommandInfo,
  BotProviderCommand,
  Provider,
} from '../../../../../shared/types';
import { SettingDivider } from '../components';
import { getModelIconByUrl } from '../../../config/models';
import { BotCommandRow, CommandField, CommandName, CommandSide } from './BotCommandRow';

interface Props {
  providerCommands: Record<Provider, BotProviderCommand>;
  byokCommands: BotByokCommandInfo[];
  busy: boolean;
  onUpdate: (provider: Provider, patch: Partial<BotProviderCommand>) => void;
  onToggleByok: (id: string, enabled: boolean) => void;
  t: (key: string) => string;
}

function byokCommandOf(info: BotByokCommandInfo, t: (key: string) => string): React.ReactNode {
  if (info.hidden) return info.enabled && <CommandSide>{t('settings.modelSources.hidden')}</CommandSide>;
  if (info.command) return <CommandName>{info.command}</CommandName>;
  return <CommandSide c="var(--error-text)">{t('settings.bot.commands.byok.unavailable')}</CommandSide>;
}

export const BotProviderCommands: React.FC<Props> = ({
  providerCommands, byokCommands, busy, onUpdate, onToggleByok, t,
}) => (
  <Box>
    <Stack gap={12}>
      {PROVIDERS.map((provider) => {
        const { command, enabled } = providerCommands[provider];
        return (
          <BotCommandRow
            key={provider}
            icon={getModelIconByUrl(PROVIDER_URLS[provider])}
            name={PROVIDER_LABELS[provider]}
            command={(
              <CommandField
                name={PROVIDER_LABELS[provider]}
                command={command}
                fallback={DEFAULT_PROVIDER_COMMANDS[provider]}
                disabled={busy || !enabled}
                onSave={(next) => onUpdate(provider, { command: next })}
                t={t}
              />
            )}
            enabled={enabled}
            busy={busy}
            onToggle={(on) => onUpdate(provider, { enabled: on })}
          />
        );
      })}
    </Stack>

    {byokCommands.length > 0 && (
      <Box>
        <SettingDivider my={14} />
        <Box data-setting="group" mb={10}>
          <Text fz="var(--font-size-base)" fw={600} c="var(--mantine-color-default-color)">
            {t('settings.bot.commands.byok.title')}
          </Text>
          <Text fz="var(--font-size-sm)" c="dimmed" lh={1.6}>
            {t('settings.bot.commands.byok.hint')}
          </Text>
        </Box>
        <Stack gap={12}>
          {byokCommands.map((info) => (
            <BotCommandRow
              key={`${info.kind}:${info.id}`}
              icon={info.kind === 'group' ? Layers : KeyRound}
              name={info.name}
              cut
              command={byokCommandOf(info, t)}
              enabled={info.enabled}
              busy={busy}
              onToggle={(on) => onToggleByok(info.id, on)}
            />
          ))}
        </Stack>
      </Box>
    )}
  </Box>
);
