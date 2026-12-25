import React, { useMemo } from 'react';
import { Group, Stack, Text } from '@mantine/core';
import { Server } from 'lucide-react';
import { SettingRow, ToggleSwitch } from '../../components';
import { AppButton } from '../../../../components/AppButton';
import { AppModal } from '../../../../components/AppModal';
import { AppTextInput } from '../../../../components/AppTextInput';
import { AppPasswordInput } from '../../../../components/AppPasswordInput';
import type { useMcpServers } from '../../hooks/useMcpServers';
import { findCatalogEntry } from '../../../../../../shared/mcpCatalog';
import { defaultMcpCommandName, slugifyCommandName } from '../../../../../../shared/mcpCommand';
import { useReservedCommandOwners } from '../../../../hooks/useMcpCommands';
import { CommandClashNotice, commandClashLines, draftCommandAssignment } from './CommandClashNotice';

type McpServers = ReturnType<typeof useMcpServers>;

interface Props {
  mcp: McpServers;
  t: (key: string) => string;
}

export const ConnectorFormModal: React.FC<Props> = ({ mcp, t }) => {
  const { form, servers } = mcp;
  const editing = form?.id ? servers.find((s) => s.id === form.id) : undefined;
  const title = form?.id ? t('settings.mcp.edit') : t('settings.mcp.addCustom');
  const entry = form ? findCatalogEntry(form.url) : undefined;

  const typed = form?.commandName.trim() ?? '';
  const resolved = typed ? slugifyCommandName(typed) : '';
  const commandHint = resolved && resolved !== typed
    ? `${t('settings.mcp.command.hint')} → /${resolved}`
    : t('settings.mcp.command.hint');

  const owners = useReservedCommandOwners();
  const commandNotice = useMemo(() => {
    if (!form?.url.trim()) return [];
    const draft = {
      id: form.id ?? '',
      name: form.name.trim(),
      url: form.url.trim(),
      commandName: slugifyCommandName(form.commandName),
      agentEnabled: form.agentEnabled,
    };
    return commandClashLines(draft.id, draftCommandAssignment(servers, owners, draft), t);
  }, [form, servers, owners, t]);

  return (
    <AppModal
      opened={form !== null}
      onClose={mcp.closeForm}
      icon={<Server size={16} />}
      title={title}
      size="lg"
    >
      {form && (
        <Stack gap="xs">
          <AppTextInput
            label={t('settings.mcp.url')}
            placeholder={t('settings.mcp.url.placeholder')}
            value={form.url}
            onChange={(e) => mcp.updateForm({ url: e.target.value })}
            mono
            size="sm"
          />
          <AppTextInput
            label={t('settings.mcp.name')}
            placeholder={t('settings.mcp.name.placeholder')}
            value={form.name}
            onChange={(e) => mcp.updateForm({ name: e.target.value })}
            size="sm"
          />
          <AppPasswordInput
            label={t('settings.mcp.token')}
            placeholder={editing?.hasToken ? t('settings.mcp.token.placeholder.keep') : t('settings.mcp.token.placeholder')}
            value={form.token}
            onChange={(e) => mcp.updateForm({ token: e.target.value })}
            mono
            size="sm"
          />
          <AppTextInput
            label={t('settings.mcp.header')}
            placeholder={t('settings.mcp.header.placeholder')}
            value={form.headerName}
            onChange={(e) => mcp.updateForm({ headerName: e.target.value })}
            mono
            size="sm"
          />
          <AppTextInput
            label={t('settings.mcp.command')}
            placeholder={`/${defaultMcpCommandName({ name: form.name, url: form.url })}`}
            description={commandHint}
            value={form.commandName}
            onChange={(e) => mcp.updateForm({ commandName: e.target.value })}
            mono
            size="sm"
          />
          <CommandClashNotice lines={commandNotice} />
          {}
          <Text fz="var(--font-size-sm)" c="dimmed" lh={1.6}>
            {entry?.auth === 'token' ? t(`settings.mcp.catalog.${entry.id}.desc`) : t('settings.mcp.token.hint')}
          </Text>
          <SettingRow
            label={t('settings.mcp.agentEnabled')}
            hint={t('settings.mcp.agentEnabled.hint')}
            control={
              <ToggleSwitch
                aria-label={t('settings.mcp.agentEnabled')}
                checked={form.agentEnabled}
                onChange={(e) => mcp.updateForm({ agentEnabled: e.currentTarget.checked })}
              />
            }
          />
          <SettingRow
            label={t('settings.mcp.autoApprove')}
            hint={t('settings.mcp.autoApprove.hint')}
            control={
              <ToggleSwitch
                aria-label={t('settings.mcp.autoApprove')}
                checked={form.autoApproveWrites}
                onChange={(e) => mcp.updateForm({ autoApproveWrites: e.currentTarget.checked })}
              />
            }
          />
          {mcp.error && <Text fz="var(--font-size-sm)" c="var(--error-text)">{mcp.error}</Text>}
          <Group justify="flex-end" gap={8} mt={4} wrap="nowrap">
            <AppButton variant="default" size="xs" onClick={mcp.closeForm} disabled={mcp.saving}>
              {t('dialog.cancel')}
            </AppButton>
            <AppButton
              variant="filled"
              size="xs"
              leftSection={<Server size={13} />}
              loading={mcp.saving}
              disabled={!mcp.formValid}
              onClick={() => { void mcp.saveForm(); }}
            >
              {t('settings.mcp.saveAndConnect')}
            </AppButton>
          </Group>
        </Stack>
      )}
    </AppModal>
  );
};
