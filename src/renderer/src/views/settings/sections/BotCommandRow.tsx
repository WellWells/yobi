import React, { useEffect, useState } from 'react';
import { Group, Stack, Text, type TextProps } from '@mantine/core';
import { BOT_COMMAND_RE } from '../../../../../shared/types';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { AppTextInput } from '../../../components/AppTextInput';
import { useHandheld } from '../../../hooks/useHandheld';
import { isWebClient } from '../../../utils/webClient';
import { ToggleSwitch } from '../components';

interface RowProps {
  icon: React.ComponentType<{ size?: number; style?: React.CSSProperties }>;
  name: string;
  cut?: boolean;
  command?: React.ReactNode;
  enabled: boolean;
  busy: boolean;
  onToggle: (enabled: boolean) => void;
}

export const BotCommandRow: React.FC<RowProps> = ({ icon: Icon, name, cut = false, command, enabled, busy, onToggle }) => {
  const handheld = useHandheld();
  const title = (
    <Text fz="var(--font-size-base)" c="var(--mantine-color-default-color)" truncate={cut && !handheld} style={{ overflowWrap: 'anywhere' }}>{name}</Text>
  );
  const control = <ToggleSwitch aria-label={name} checked={enabled} disabled={busy} onChange={(e) => onToggle(e.currentTarget.checked)} />;
  return (
    <Group justify="space-between" align="center" gap={8} wrap="nowrap" data-setting="row" data-mark="icon">
      <Group gap={8} align="center" wrap="nowrap" style={{ minWidth: 0 }}>
        <Icon size={14} style={{ flexShrink: 0 }} />
        {handheld ? <Stack gap={0} style={{ minWidth: 0 }}>{title}{command}</Stack> : title}
      </Group>
      {handheld ? control : <Group gap={8} align="center" wrap="nowrap">{command}{control}</Group>}
    </Group>
  );
};

interface SideProps extends TextProps {
  children: string;
}

export const CommandSide: React.FC<SideProps> = (props) => {
  const handheld = useHandheld();
  return <Text fz="var(--font-size-sm)" c="dimmed" style={{ overflowWrap: 'anywhere' }} {...(handheld ? {} : { w: 162, ta: 'right' as const })} {...props} />;
};

export const CommandName: React.FC<{ children: string }> = ({ children }) => {
  const handheld = useHandheld();
  return <CommandSide fz={handheld ? 'var(--font-size-sm)' : 'var(--font-size-base)'} ff="monospace">{`/${children}`}</CommandSide>;
};

interface FieldProps {
  name: string;
  command: string;
  fallback: string;
  disabled: boolean;
  onSave: (command: string) => void;
  t: (key: string) => string;
}

export const CommandField: React.FC<FieldProps> = ({ name, command, fallback, disabled, onSave, t }) => {
  const [typed, setTyped] = useState(command);
  useEffect(() => { setTyped(command); }, [command]);
  if (isWebClient()) return <CommandName>{command || fallback}</CommandName>;

  const trimmed = typed.trim().toLowerCase();
  const invalid = trimmed !== '' && !BOT_COMMAND_RE.test(trimmed);
  return (
    <Group gap={8} align="center" wrap="nowrap">
      <Text fz="var(--font-size-base)" c="dimmed">/</Text>
      <AppTextInput
        aria-label={fillTemplate(t('a11y.f.commandName'), { name })}
        tone="body"
        mono
        w={150}
        value={typed}
        onChange={(e) => setTyped(e.currentTarget.value)}
        onBlur={() => { if (!invalid && trimmed !== command) onSave(trimmed); }}
        placeholder={fallback}
        disabled={disabled}
        error={invalid ? t('settings.bot.commands.invalid') : undefined}
      />
    </Group>
  );
};
