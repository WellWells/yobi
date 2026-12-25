import React, { useState } from 'react';
import { Badge, Code, Collapse, Group, ScrollArea, Stack, Text } from '@mantine/core';
import { ChevronDown, ChevronRight, TriangleExclamationPoint, ShieldCheck, Terminal, Workflow } from 'lucide-react';
import type { AgentConfirmChoice, AgentConfirmPayload, AgentConfirmRow } from '../../../shared/types';
import { fillTemplate } from '../../../shared/fillTemplate';
import { FlowEditRows } from './FlowEditRows';
import { useI18nStore } from '../store/i18nStore';
import { AppButton } from './AppButton';

function formatRunAt(runAt: string, locale: string): string {
  const date = new Date(runAt);
  if (Number.isNaN(date.getTime())) return runAt;
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(date);
}

function rowValue(row: AgentConfirmRow, t: (key: string) => string): string {
  return row.valueKey ? fillTemplate(t(row.valueKey), row.vars ?? {}) : row.value;
}

function ConfirmRows({ rows, shell, t }: { rows: AgentConfirmRow[]; shell: boolean; t: (key: string) => string }) {
  return (
    <Stack gap={8}>
      {rows.map((row) => (
        <Group key={`${row.key}-${row.value}`} gap={12} wrap="nowrap" align="flex-start">
          <Text fz="var(--font-size-xs)" c="dimmed" w={72} style={{ flexShrink: 0, lineHeight: 1.6 }}>
            {shell ? t(`agent.shell.confirm.row.${row.key}`) : t(`agent.mcp.confirm.row.${row.key}`)}
          </Text>
          <Text fz="var(--font-size-sm)" c="var(--text-primary)" style={{ lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {rowValue(row, t)}
          </Text>
        </Group>
      ))}
    </Stack>
  );
}

export function isDangerousConfirm(request: AgentConfirmPayload): boolean {
  if (request.kind === 'shell') return true;
  if (request.kind === 'flow') return request.sensitiveTypes.length > 0;
  return request.danger === true;
}

export function confirmHeading(request: AgentConfirmPayload): { titleKey: string; icon: React.ReactNode } {
  const titleKey = request.kind === 'flow'
    ? (request.edit ? 'agent.flow.edit.title' : 'agent.flow.confirm.title')
    : request.kind === 'shell' ? 'agent.shell.confirm.title' : 'agent.mcp.confirm.title';
  const icon = request.kind === 'shell'
    ? <Terminal size={18} />
    : isDangerousConfirm(request)
      ? <TriangleExclamationPoint size={18} />
      : request.kind === 'flow' ? <Workflow size={18} /> : <ShieldCheck size={18} />;
  return { titleKey, icon };
}

interface AgentConfirmContentProps {
  request: AgentConfirmPayload;
  onRespond: (choice: AgentConfirmChoice) => void;
}

export function AgentConfirmContent({ request: current, onRespond: respond }: AgentConfirmContentProps) {
  const t = useI18nStore((s) => s.t);
  const locale = useI18nStore((s) => s.locale);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const isFlow = current.kind === 'flow';
  const flowEdit = current.kind === 'flow' ? current.edit : undefined;
  const isShell = current.kind === 'shell';
  const isMcp = current.kind === 'mcp';
  const rows = current.kind === 'mcp' || current.kind === 'shell' ? current.rows ?? [] : [];
  const summary = current.kind === 'mcp' || current.kind === 'shell' ? current.summary ?? '' : '';
  const dangerous = isDangerousConfirm(current);
  const alwaysFor = current.kind === 'shell' ? current.alwaysFor ?? [] : [];
  const allowAlways = (isMcp && current.allowAlways !== false) || alwaysFor.length > 0;
  const flowMessageKey = flowEdit ? 'agent.flow.edit.message' : 'agent.flow.confirm.message';
  const flowSaveKey = flowEdit ? 'agent.flow.edit.save' : 'agent.flow.confirm.save';
  const runAt = current.kind === 'flow' && !flowEdit ? current.runAt : undefined;
  const flowNewDetail = runAt && current.kind === 'flow' && current.sensitiveTypes.length === 0
    ? 'agent.flow.confirm.detailOnce'
    : 'agent.flow.confirm.detail';
  const detailKey = flowEdit
    ? (flowEdit.paused ? 'agent.flow.edit.detailPaused' : flowEdit.enabled ? 'agent.flow.edit.detailEnabled' : 'agent.flow.edit.detail')
    : isFlow ? flowNewDetail : isShell ? 'agent.shell.confirm.detail' : undefined;
  const denyKey = isFlow ? 'agent.flow.confirm.discard' : isShell ? 'agent.shell.confirm.deny' : 'agent.mcp.confirm.deny';
  const allowKey = isFlow ? flowSaveKey : isShell ? 'agent.shell.confirm.allow' : 'agent.mcp.confirm.allow';

  return (
    <Stack gap={14}>
      <Text fz="var(--font-size-sm)" c="var(--text-primary)" style={{ lineHeight: 1.6 }}>
        {isFlow
          ? fillTemplate(t(flowMessageKey), { name: current.flowName, count: String(current.stepTypes.length) })
          : isShell
            ? fillTemplate(t('agent.shell.confirm.message'), { shell: current.interpreter })
            : fillTemplate(t('agent.mcp.confirm.message'), { tool: current.action, server: current.serverName })}
      </Text>

      {summary ? (
        <Text fz="var(--font-size-sm)" fw={600} c="var(--text-primary)" style={{ lineHeight: 1.6, wordBreak: 'break-word' }}>
          {summary}
        </Text>
      ) : null}

      {runAt ? (
        <Text fz="var(--font-size-sm)" fw={600} c="var(--text-primary)" style={{ lineHeight: 1.6 }}>
          {fillTemplate(t('agent.flow.confirm.runAt'), { time: formatRunAt(runAt, locale) })}
        </Text>
      ) : null}

      {current.kind === 'flow' && current.recipients?.length ? (
        <Text fz="var(--font-size-sm)" c="var(--text-primary)" style={{ lineHeight: 1.6, wordBreak: 'break-word' }}>
          {fillTemplate(t('agent.flow.confirm.recipients'), { names: current.recipients.map((recipient) => {
            if (recipient.kind === 'everyone') return t('agent.flow.confirm.recipient.everyone');
            if (recipient.kind === 'sender') return t('agent.flow.confirm.recipient.sender');
            return recipient.name ?? '';
          }).join(t('flow.build.recipient.separator')) })}
        </Text>
      ) : null}

      {flowEdit ? (
        <FlowEditRows edit={flowEdit} t={t} />
      ) : isFlow ? (
        <Stack gap={6}>
          <Text fz="var(--font-size-xs)" c="dimmed" fw={600}>
            {t('agent.flow.confirm.steps')}
          </Text>
          <ScrollArea.Autosize mah={140}>
            <Group gap={6}>
              {current.stepTypes.map((type, index) => (
                <Badge
                  key={`${type}-${index}`}
                  variant="light"
                  color={current.sensitiveTypes.includes(type) ? 'var(--mantine-color-error)' : undefined}
                >
                  {t(`flow.skill.${type}`)}
                </Badge>
              ))}
            </Group>
          </ScrollArea.Autosize>
        </Stack>
      ) : (rows.some(({ key }) => key !== 'sensitive') || summary) && !isShell ? (
        <Stack gap={10}>
          {rows.length > 0 && <ConfirmRows rows={rows} shell={false} t={t} />}
          <AppButton
            variant="subtle"
            size="compact-sm"
            leftSection={detailsOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            onClick={() => setDetailsOpen((open) => !open)}
            style={{ alignSelf: 'flex-start' }}
          >
            {t('agent.mcp.confirm.details')}
          </AppButton>
          <Collapse expanded={detailsOpen}>
            <ScrollArea.Autosize mah={180}>
              <Code block fz="var(--font-size-xs)" style={{ background: 'var(--bg-tertiary)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                {isMcp ? current.argsPreview : ''}
              </Code>
            </ScrollArea.Autosize>
          </Collapse>
        </Stack>
      ) : (
        <Stack gap={6}>
          {}
          {}
          {rows.length > 0 && <ConfirmRows rows={rows} shell={isShell} t={t} />}
          <ScrollArea.Autosize mah={220}>
            <Code
              block
              fz="var(--font-size-xs)"
              style={{ background: 'var(--bg-tertiary)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}
            >
              {isShell ? current.command : current.argsPreview}
            </Code>
          </ScrollArea.Autosize>
          {isShell && (
            <Text fz="var(--font-size-xs)" c="dimmed">
              {fillTemplate(t('agent.shell.confirm.where'), { cwd: current.cwd })}
            </Text>
          )}
        </Stack>
      )}

      {isFlow && dangerous && (
        <Text fz="var(--font-size-sm)" c="var(--error-text)" style={{ lineHeight: 1.6 }}>
          {fillTemplate(t('agent.flow.confirm.warning'), { types: current.sensitiveTypes.map((type) => t(`flow.skill.${type}`)).join(t('common.listSeparator')) })}
        </Text>
      )}

      {detailKey && (
        <Text fz="var(--font-size-sm)" c="dimmed" style={{ lineHeight: 1.6 }}>
          {t(detailKey)}
        </Text>
      )}

      {alwaysFor.length > 0 && (
        <Text fz="var(--font-size-xs)" c="dimmed" style={{ lineHeight: 1.6 }}>
          {fillTemplate(t('agent.shell.confirm.alwaysHint'), { what: alwaysFor.join(t('flow.build.recipient.separator')) })}
        </Text>
      )}
      {current.kind === 'shell' && current.oneTimeAction && (
        <Text fz="var(--font-size-xs)" c="dimmed" style={{ lineHeight: 1.6 }}>
          {fillTemplate(t('agent.shell.oneTimeHint'), { action: current.oneTimeAction })}
        </Text>
      )}

      <Group justify="flex-end" gap={8}>
        <AppButton variant="default" onClick={() => respond('deny')}>
          {t(denyKey)}
        </AppButton>
        {}
        {allowAlways && (
          <AppButton variant="subtle" onClick={() => respond('approveAlways')}>
            {isShell ? t('agent.shell.confirm.always') : t('agent.mcp.confirm.always')}
          </AppButton>
        )}
        <AppButton color={dangerous ? 'red' : undefined} onClick={() => respond('approve')}>
          {t(allowKey)}
        </AppButton>
      </Group>
    </Stack>
  );
}
