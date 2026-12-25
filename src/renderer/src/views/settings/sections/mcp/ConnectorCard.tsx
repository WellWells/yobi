import React from 'react';
import { ActionIcon, Badge, Box, Group, Loader, Stack, Text } from '@mantine/core';
import { Menu } from '../../../../components/AppMenu';
import { KeyRound, LogIn, EllipsisVertical, Pencil, Plug, Trash, Unplug } from 'lucide-react';
import { AppButton } from '../../../../components/AppButton';
import { AtComputer } from '../../../../components/AtComputer';
import { isWebClient } from '../../../../utils/webClient';
import { DangerMenuItem } from '../../../../components/DangerMenuItem';
import { TooltipTarget } from '../../../../components/TooltipTarget';
import { Z_POPOVER } from '../../../../config/zLayers';
import { ConnectorTile } from './ConnectorTile';
import classes from './ConnectorCard.module.css';
import { connectorCardDetail } from './connectorTiles';
import { BotAccessCaption } from '../BotAccessCaption';
import { CommandClashNotice } from './CommandClashNotice';
import type { McpCatalogEntry } from '../../../../../../shared/mcpCatalog';
import type { McpServerView } from '../../../../../../shared/types';
import { fillTemplate } from '../../../../../../shared/fillTemplate';

export interface ConnectorCardProps {
  entry?: McpCatalogEntry;
  server?: McpServerView;
  name: string;
  description: string;
  botAccess?: string;
  commandNotice?: readonly string[];
  busy: boolean;
  t: (key: string) => string;
  onAdd: () => void;
  onConnect: () => void;
  onDisconnect: () => void;
  onEdit: () => void;
  onRemove: () => void;
  onOpenTools: () => void;
}

export type ConnectorCardAction = 'connect' | 'token' | 'signIn';

export function connectorCardAction(
  entry: McpCatalogEntry | undefined,
  server: McpServerView | undefined,
): ConnectorCardAction | null {
  if (!server) return entry?.auth === 'token' ? 'token' : 'connect';
  if (server.status === 'connected') return null;
  return server.status === 'needs_auth' ? 'signIn' : 'connect';
}

const ACTION_LOOK: Record<ConnectorCardAction, { icon: React.ReactNode; labelKey: string }> = {
  connect: { icon: <Plug size={12} />, labelKey: 'settings.mcp.connect' },
  token: { icon: <KeyRound size={12} />, labelKey: 'settings.mcp.enterToken' },
  signIn: { icon: <LogIn size={12} />, labelKey: 'settings.mcp.signIn' },
};

export const ConnectorCard: React.FC<ConnectorCardProps> = ({
  entry, server, name, description, botAccess, commandNotice, busy, t,
  onAdd, onConnect, onDisconnect, onEdit, onRemove, onOpenTools,
}) => {
  const status = server?.status;
  const connected = status === 'connected';
  const pending = busy || status === 'connecting';
  const needsAuth = status === 'needs_auth' || status === 'error';
  const toolCount = server?.toolCount ?? 0;
  const interactive = connected && toolCount > 0;
  const kind = connectorCardAction(entry, server);
  const action = kind ? ACTION_LOOK[kind] : null;
  const actionButton = action && (
    <AppButton
      variant="default"
      size="compact-xs"
      leftSection={action.icon}
      onClick={server ? onConnect : onAdd}
      style={{ flexShrink: 0 }}
    >
      {t(action.labelKey)}
    </AppButton>
  );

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
      onClick={interactive ? onOpenTools : undefined}
    >
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap={10}>
        <Group gap={10} align="flex-start" wrap="nowrap" flex={1} miw={0}>
          <ConnectorTile entry={entry} />
          <Stack gap={3} miw={0}>
            <Group gap={6} wrap="nowrap" miw={0}>
              <Text fz="var(--font-size-base)" fw={600} c="var(--text-primary)" truncate>{name}</Text>
              {connected && (
                <Badge variant="light" color="var(--mantine-color-success)" size="sm">
                  {fillTemplate(t('settings.mcp.toolCount'), { count: String(toolCount) })}
                </Badge>
              )}
              {needsAuth && (
                <Badge
                  variant="light"
                  color={status === 'error' ? 'var(--mantine-color-error)' : 'var(--mantine-color-warning)'}
                  size="sm"
                >
                  {t(status === 'error' ? 'settings.mcp.status.error' : 'settings.mcp.status.needsAuth')}
                </Badge>
              )}
            </Group>
            <Text fz="var(--font-size-sm)" c="dimmed" lh={1.5} lineClamp={2}>
              {connectorCardDetail(server, description)}
            </Text>
            {commandNotice && <CommandClashNotice lines={commandNotice} />}
            {botAccess && <BotAccessCaption text={botAccess} />}
          </Stack>
        </Group>

        <Group gap={4} wrap="nowrap" align="center" style={{ flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
          {pending && <Loader size={16} />}
          {}
          {!pending && (kind === 'signIn' ? <AtComputer as="word">{actionButton}</AtComputer> : actionButton)}
          {}
          {server && (connected || !isWebClient()) && (
            <Menu position="bottom-end" withinPortal zIndex={Z_POPOVER}>
              <Menu.Target>
                <TooltipTarget label={t('common.moreActions')} position="bottom">
                  <ActionIcon variant="subtle" size={30} aria-label={t('common.moreActions')}>
                    <EllipsisVertical size={15} />
                  </ActionIcon>
                </TooltipTarget>
              </Menu.Target>
              <Menu.Dropdown>
                {connected && (
                  <Menu.Item leftSection={<Unplug size={14} />} onClick={onDisconnect}>
                    {t('settings.mcp.disconnect')}
                  </Menu.Item>
                )}
                <AtComputer as="nothing">
                  <Menu.Item leftSection={<Pencil size={14} />} onClick={onEdit}>
                    {t('settings.mcp.edit')}
                  </Menu.Item>
                  <DangerMenuItem leftSection={<Trash size={14} />} onClick={onRemove}>
                    {t('settings.mcp.delete')}
                  </DangerMenuItem>
                </AtComputer>
              </Menu.Dropdown>
            </Menu>
          )}
        </Group>
      </Group>
    </Box>
  );
};
