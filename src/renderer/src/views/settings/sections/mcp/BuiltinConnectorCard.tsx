import React from 'react';
import { Badge, Box, Group, Loader, Stack, Text } from '@mantine/core';
import { AtComputer } from '../../../../components/AtComputer';
import { ToggleSwitch } from '../../../../components/ToggleSwitch';
import { ConnectorTile } from './ConnectorTile';
import { findBuiltinConnector } from '../../../../../../shared/builtinConnectors';
import classes from './ConnectorCard.module.css';
import { BotAccessCaption } from '../BotAccessCaption';
import { CommandClashNotice } from './CommandClashNotice';
import type { useMcpServers } from '../../hooks/useMcpServers';
import { fillTemplate } from '../../../../../../shared/fillTemplate';

interface Props {
  mcp: ReturnType<typeof useMcpServers>;
  t: (key: string) => string;
  id: string;
  title: string;
  description: string;
  toggleLabel: string;
  onOpenTools: (id: string) => void;
  waitingError?: string;
  setup?: React.ReactNode;
  footer?: React.ReactNode;
  whenOn?: React.ReactNode;
  botAccess?: string;
  commandNotice?: readonly string[];
}

export const BuiltinConnectorCard: React.FC<Props> = ({
  mcp, t, id, title, description, toggleLabel, onOpenTools, waitingError, setup, footer, whenOn, botAccess, commandNotice,
}) => {
  const server = mcp.servers.find((s) => s.id === id);
  const url = findBuiltinConnector(id)?.descriptor().url ?? '';
  const enabled = Boolean(server);
  const connected = server?.status === 'connected';
  const pending = mcp.busyId === id || server?.status === 'connecting';
  const toolCount = server?.toolCount ?? 0;
  const interactive = connected && toolCount > 0;
  const waiting = waitingError !== undefined && server?.error === waitingError;

  return (
    <Box
      p={12}
      h="100%"
      className={classes.card}
      data-setting="item"
      data-mark="tile"
      data-interactive={interactive || undefined}
      style={{
        border: '1px solid var(--border)',
        borderRadius: 'var(--mantine-radius-md)',
        background: 'var(--bg-secondary)',
        cursor: interactive ? 'pointer' : 'default',
      }}
      onClick={interactive ? () => onOpenTools(id) : undefined}
    >
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap={10}>
        <Group gap={10} align="flex-start" wrap="nowrap" flex={1} miw={0}>
          <ConnectorTile url={url} />
          <Stack gap={3} miw={0}>
            <Group gap={6} wrap="nowrap" miw={0}>
              <Text fz="var(--font-size-base)" fw={600} c="var(--text-primary)" truncate>
                {title}
              </Text>
              {connected && (
                <Badge variant="light" color="var(--mantine-color-success)" size="sm">
                  {fillTemplate(t('settings.mcp.toolCount'), { count: String(toolCount) })}
                </Badge>
              )}
              {server?.status === 'error' && !waiting && (
                <Badge variant="light" color="var(--mantine-color-error)" size="sm">
                  {t('settings.mcp.status.error')}
                </Badge>
              )}
            </Group>
            {}
            <Text fz="var(--font-size-sm)" c="dimmed" lh={1.5} lineClamp={server?.error && !connected ? 2 : undefined}>
              {}
              {server?.error && !connected ? t(server.error) : description}
            </Text>
            {commandNotice && <CommandClashNotice lines={commandNotice} />}
            {botAccess && <BotAccessCaption text={botAccess} />}
          </Stack>
        </Group>

        <Group gap={6} wrap="nowrap" style={{ flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
          {pending && <Loader size={16} />}
          {!pending && (
            <ToggleSwitch
              checked={enabled}
              onChange={(e) => void mcp.setBuiltin(id, e.currentTarget.checked)}
              aria-label={toggleLabel}
            />
          )}
        </Group>
      </Group>

      {setup && enabled && !connected && !pending && (
        <Box mt={10} pl={40}>
          <AtComputer as="text">{setup}</AtComputer>
        </Box>
      )}

      {enabled && whenOn && (
        <Box mt={10} pl={40} onClick={(e) => e.stopPropagation()}>
          <AtComputer as="text">{whenOn}</AtComputer>
        </Box>
      )}

      {footer && (
        <Box mt={10} pl={40} onClick={(e) => e.stopPropagation()}>
          <AtComputer as="text">{footer}</AtComputer>
        </Box>
      )}
    </Box>
  );
};
