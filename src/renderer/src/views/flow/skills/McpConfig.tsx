import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Stack, Text } from '@mantine/core';
import { Info, RefreshCw, Settings, TriangleExclamationPoint } from 'lucide-react';
import { AppButton } from '../../../components/AppButton';
import { AppTextarea } from '../../../components/AppTextarea';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { StatusLine } from '../../../components/StatusLine';
import { ToggleSwitch } from '../../../components/ToggleSwitch';
import { mcpApi } from '../../../api/electronApi';
import { useAppStore } from '../../../store/appStore';
import { useMcpStore } from '../../../store/useMcpStore';
import { connectorTitle } from '../../../../../shared/builtinConnectors';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { reachableOnSend } from '../../../../../shared/mcpConnectOnUse';
import {
  argumentsAreEmpty,
  argumentsSkeleton,
  blankRequiredArguments,
  effectiveMcpAccess,
  findStepServer,
  interpolateMcpArguments,
  missingRequiredArguments,
  storedMcpAccess,
  unknownArguments,
  type McpFlowTool,
  type McpFlowToolField,
  type McpFlowToolsResult,
  type McpStepAccess,
} from '../../../../../shared/mcpFlowStep';
import type { McpServerView } from '../../../../../shared/types';
import type { SkillConfigProps } from './types';

const REFRESH_DELAY_MS = 400;

const ACCESS_ORDER: readonly McpStepAccess[] = ['read', 'write', 'delete'];

type Translate = (key: string) => string;

export function argumentsForTool(current: string, tool: Pick<McpFlowTool, 'fields'> | undefined): string {
  return argumentsAreEmpty(current) ? argumentsSkeleton(tool?.fields ?? []) : current;
}

function serverLabel(server: McpServerView, t: Translate): string {
  const title = connectorTitle(server, t);
  if (reachableOnSend(server)) return title;
  const state = server.status === 'error' ? 'unavailable' : 'needsSignIn';
  return `${title} · ${t(`flow.skill.mcp.server.${state}`)}`;
}

function fieldLine(field: McpFlowToolField): string {
  const type = field.options ? field.options.join(' | ') : field.type;
  return `${field.name}${field.required ? '*' : ''}${type ? `: ${type}` : ''}`;
}

export const McpConfig: React.FC<SkillConfigProps> = ({ step, onChange, t }) => {
  const currentView = useAppStore((s) => s.currentView);
  const openSettingsCategory = useAppStore((s) => s.openSettingsCategory);
  const servers = useMcpStore((s) => s.servers);
  const [result, setResult] = useState<McpFlowToolsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [retry, setRetry] = useState(0);
  const connectTried = useRef('');

  const serverRef = step.config.server ?? '';
  const toolName = step.config.tool ?? '';
  const argsText = step.config.arguments ?? '';
  const server = findStepServer(servers, serverRef);
  const serverId = server?.id ?? '';
  const serverStatus = server?.status;

  useEffect(() => {
    if (currentView !== 'flow' || !serverId) {
      setResult(null);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      const connect = connectTried.current !== `${serverId}#${retry}`;
      connectTried.current = `${serverId}#${retry}`;
      setLoading(true);
      void mcpApi.flowTools({ serverId, connect, ...(toolName ? { tool: toolName, args: argsText } : {}) })
        .then((next) => { if (!cancelled) setResult(next); })
        .catch(() => { if (!cancelled) setResult({ status: 'unavailable', tools: [] }); })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, REFRESH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [currentView, serverId, serverStatus, toolName, argsText, retry]);

  const userEdited = useRef(false);
  const edit = (next: Record<string, string>): void => {
    userEdited.current = true;
    onChange(next);
  };
  const liveAccess = result?.selectedAccess;
  useEffect(() => {
    if (!userEdited.current || !liveAccess || liveAccess === step.config.access) return;
    onChange({ ...step.config, access: liveAccess });
  }, [result]);

  const tools: McpFlowTool[] = useMemo(() => result?.tools ?? [], [result]);
  const picked = tools.find((tool) => tool.name === toolName);

  const serverName = connectorTitle(server ?? { id: serverRef, name: serverRef }, t);
  const serverOptions = useMemo(() => {
    const options = servers.map((entry) => ({ value: entry.id, label: serverLabel(entry, t) }));
    if (serverRef && !server) options.push({ value: serverRef, label: fillTemplate(t('flow.skill.mcp.server.missing'), { server: serverName }) });
    return options;
  }, [servers, serverRef, serverName, server, t]);

  const toolOptions = useMemo(() => {
    const groups = ACCESS_ORDER
      .map((access) => ({
        group: t(`flow.skill.mcp.access.${access}`),
        items: tools.filter((tool) => tool.access === access).map((tool) => ({ value: tool.name, label: tool.title ?? tool.name })),
      }))
      .filter((group) => group.items.length > 0);
    if (toolName && !picked) return [{ value: toolName, label: toolName }, ...groups];
    return groups;
  }, [tools, toolName, picked, t]);

  const parsed = interpolateMcpArguments(argsText, (name) => `{{${name}}}`);
  const missing = parsed.ok && picked ? missingRequiredArguments(parsed.value, picked.fields) : [];
  const blank = parsed.ok && picked ? blankRequiredArguments(parsed.value, picked.fields) : [];
  const unknown = parsed.ok && picked ? unknownArguments(parsed.value, picked.fields) : [];
  const argsError = !parsed.ok
    ? t(parsed.reason === 'notObject' ? 'flow.skill.mcp.arguments.notObject' : 'flow.skill.mcp.arguments.invalid')
    : missing.length > 0 ? fillTemplate(t('flow.skill.mcp.arguments.missing'), { fields: missing.join(t('common.listSeparator')) }) : undefined;

  const storedAccess = storedMcpAccess(step.config.access);
  const access = liveAccess ? effectiveMcpAccess(storedAccess, liveAccess) : storedAccess;
  const status = result?.status;
  const toolGone = Boolean(toolName) && status === 'connected' && !loading && !picked;
  const unconfirmedDelete = liveAccess === 'delete' && storedAccess !== 'delete';

  return (
    <Stack gap="xs">
      <SelectDropdown
        label={t('flow.skill.mcp.server')}
        placeholder={t('flow.skill.mcp.server.placeholder')}
        options={serverOptions}
        value={server?.id ?? (serverRef || null)}
        onChange={(next) => edit({ ...step.config, server: next, tool: '', access: '', arguments: '' })}
        searchable
        nothingFoundMessage={t('flow.skill.mcp.noServers')}
        size="sm"
      />
      {servers.length === 0 && (
        <Text fz="xs" c="var(--text-muted)">{t('flow.skill.mcp.noServers')}</Text>
      )}

      {server && status === 'needsSignIn' && (
        <Alert color="var(--mantine-color-warning)" icon={<Info size={14} />} p="xs">
          <Stack gap={6}>
            <Text fz="xs" style={{ lineHeight: 1.6 }}>{fillTemplate(t('flow.skill.mcp.signIn'), { server: serverName })}</Text>
            <AppButton
              variant="light"
              color="var(--mantine-color-warning)"
              size="compact-xs"
              leftSection={<Settings size={12} />}
              onClick={() => openSettingsCategory('connectors')}
              style={{ alignSelf: 'flex-start' }}
            >
              {t('flow.setup.openSettings')}
            </AppButton>
          </Stack>
        </Alert>
      )}
      {server && status === 'unavailable' && (
        <Alert color="var(--mantine-color-warning)" icon={<Info size={14} />} p="xs">
          <Stack gap={6}>
            <Text fz="xs" style={{ lineHeight: 1.6 }}>{fillTemplate(t('flow.skill.mcp.unavailable'), { server: serverName })}</Text>
            <AppButton
              variant="light"
              color="var(--mantine-color-warning)"
              size="compact-xs"
              leftSection={<RefreshCw size={12} />}
              loading={loading}
              onClick={() => setRetry((count) => count + 1)}
              style={{ alignSelf: 'flex-start' }}
            >
              {t('flow.skill.mcp.retry')}
            </AppButton>
          </Stack>
        </Alert>
      )}

      <SelectDropdown
        label={t('flow.skill.mcp.tool')}
        placeholder={loading && tools.length === 0 ? t('flow.skill.mcp.tool.loading') : t('flow.skill.mcp.tool.placeholder')}
        options={toolOptions}
        value={toolName || null}
        onChange={(next) => {
          const tool = tools.find((entry) => entry.name === next);
          edit({
            ...step.config,
            tool: next,
            access: tool?.access ?? '',
            arguments: argumentsForTool(argsText, tool),
          });
        }}
        searchable
        disabled={!server}
        error={toolGone ? t('flow.skill.mcp.tool.gone') : undefined}
        size="sm"
      />
      {toolName && access === 'read' && (
        <Text fz="xs" c="var(--text-muted)">{t('flow.skill.mcp.access.read.hint')}</Text>
      )}
      {toolName && unconfirmedDelete && (
        <StatusLine tone="error">{t('flow.skill.mcp.access.unconfirmedDelete')}</StatusLine>
      )}
      {toolName && (access === 'write' || access === 'delete') && (
        <Alert
          color={access === 'delete' ? 'var(--mantine-color-error)' : 'var(--mantine-color-warning)'}
          icon={<TriangleExclamationPoint size={14} />}
          p="xs"
        >
          <Text fz="xs" style={{ lineHeight: 1.6 }}>
            {fillTemplate(t(`flow.skill.mcp.access.${access}.hint`), { server: serverName })}
          </Text>
        </Alert>
      )}

      <AppTextarea
        label={t('flow.skill.mcp.arguments')}
        placeholder={t('flow.skill.mcp.arguments.placeholder')}
        value={argsText}
        onChange={(e) => edit({ ...step.config, arguments: e.currentTarget.value })}
        minRows={3}
        maxRows={16}
        autosize
        mono
        size="sm"
        error={argsError}
      />
      {parsed.ok && parsed.repaired && (
        <Text fz="xs" c="var(--warning-text)" ff="monospace" style={{ wordBreak: 'break-all' }}>
          {fillTemplate(t('flow.skill.mcp.arguments.readAs'), { json: JSON.stringify(parsed.value) })}
        </Text>
      )}
      {unknown.length > 0 && (
        <StatusLine tone="warning">{fillTemplate(t('flow.skill.mcp.arguments.unknown'), { fields: unknown.join(t('common.listSeparator')) })}</StatusLine>
      )}
      {blank.length > 0 && (
        <StatusLine tone="warning">{fillTemplate(t('flow.skill.mcp.arguments.blank'), { fields: blank.join(t('common.listSeparator')) })}</StatusLine>
      )}
      {picked && picked.fields.length > 0 && (
        <Text fz="xs" c="var(--text-muted)">
          {fillTemplate(t('flow.skill.mcp.fields'), { fields: picked.fields.map(fieldLine).join(' · ') })}
        </Text>
      )}

      <ToggleSwitch
        label={t('flow.skill.mcp.emitFailFlag')}
        size="sm"
        checked={step.config.emitFailFlag === 'true'}
        onChange={(e) => onChange({ ...step.config, emitFailFlag: e.currentTarget.checked ? 'true' : 'false' })}
      />
      {step.config.emitFailFlag === 'true' && (
        <Text fz="xs" c="var(--text-muted)">
          {fillTemplate(t('flow.skill.mcp.emitFailFlag.hint'), { flag: `{{${step.outputKey}.isFailed}}` })}
        </Text>
      )}

      <Text fz="xs" c="var(--text-muted)">
        {fillTemplate(t('flow.skill.mcp.outputHint'), { outputKey: `{{${step.outputKey}}}` })}
      </Text>
    </Stack>
  );
};
