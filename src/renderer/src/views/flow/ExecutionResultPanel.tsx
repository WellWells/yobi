import React, { useCallback, useMemo } from 'react';
import { Box, Button, Code, Group, Spoiler, Stack, Text, Tooltip } from '@mantine/core';
import { Check, Copy, Download, RotateCcwClock } from 'lucide-react';
import { SectionCard } from '../../components/SectionCard';
import { CopyIconButton } from '../../components/CopyIconButton';
import {
  LABEL_OFFSET,
  PROGRESS_ROW_STYLE,
  ProgressMark,
  type ProgressState,
} from '../../components/ProgressMark';
import { flowApi } from '../../api/electronApi';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import { stepHasOutput } from './StepCard';
import { buildFlowRunMarkdown, stepLogsById } from './flowRunExport';
import { stepProgressNote, stepReadNote } from './stepRunNote';
import { isCodeOutput } from './flowCapabilities';
import { useFlowStore } from '../../store/useFlowStore';
import { useI18nStore } from '../../store/i18nStore';
import { stepRunKey } from '../../store/flowHelpers';
import type { FlowStepStatus, SkillInstance } from '../../../../shared/types';

const MARK_BY_STATUS: Record<FlowStepStatus, ProgressState> = {
  completed: 'done',
  error: 'failed',
  running: 'active',
  skipped: 'skipped',
  pending: 'pending',
};

export function stepMark(status: FlowStepStatus, flowRunning: boolean, error?: string): ProgressState {
  if (status === 'completed' && error) return 'softFailed';
  if (status === 'running' && !flowRunning) return 'pending';
  return MARK_BY_STATUS[status];
}

interface ExecutionStepRowProps {
  step: SkillInstance;
  status: FlowStepStatus;
  output?: string;
  note?: string;
  runNote?: string;
  error?: string;
  displayError?: string;
  flowRunning: boolean;
  changedSince: boolean;
  t: (k: string) => string;
}

const ExecutionStepRow = React.memo(({
  step, status, output, note, runNote, error, displayError, flowRunning, changedSince, t,
}: ExecutionStepRowProps) => {
  const copyLabel = t('common.copy');
  const copiedLabel = t('common.copied');
  const { copied: keyCopied, copy: copyKey } = useCopyFeedback();
  return (
    <Box>
      <Box style={PROGRESS_ROW_STYLE}>
        <ProgressMark state={stepMark(status, flowRunning, error)} />
        <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
          <Text fz="xs" fw={500} c={status === 'skipped' ? 'dimmed' : undefined}>{step.label}</Text>
          {changedSince && (
            <Tooltip label={t('flow.run.changedSince.hint')} position="top">
              <Text fz="xs" c="var(--text-muted)" data-changed-since-run="" style={{ whiteSpace: 'nowrap' }}>{t('flow.run.changedSince')}</Text>
            </Tooltip>
          )}
          {stepHasOutput(step) && (
            <Tooltip label={keyCopied ? copiedLabel : copyLabel} position="top">
              <Code fz="xs" style={{ cursor: 'pointer' }} onClick={() => { void copyKey(`{{${step.outputKey}}}`); }}>{`{{${step.outputKey}}}`}</Code>
            </Tooltip>
          )}
        </Group>
      </Box>
      {runNote && <Text fz="xs" c="dimmed" mt={2} pl={LABEL_OFFSET} style={{ fontVariantNumeric: 'tabular-nums' }}>{runNote}</Text>}
      {output && (
        <Group gap={4} wrap="nowrap" align="flex-start" mt={2} pl={LABEL_OFFSET}>
          <Box style={{ flex: 1, minWidth: 0 }}>
            <Spoiler maxHeight={72} showLabel={t('common.showMore')} hideLabel={t('common.showLess')}>
              <Text className="selectable" fz="xs" c="dimmed" ff={isCodeOutput(step.type, output) ? 'monospace' : undefined} style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {output}
              </Text>
            </Spoiler>
          </Box>
          <CopyIconButton value={output} copyLabel={copyLabel} copiedLabel={copiedLabel} size="sm" />
        </Group>
      )}
      {note && (
        <Text fz="xs" c="dimmed" mt={2} pl={LABEL_OFFSET}>{t(`flow.execution.note.${note}`)}</Text>
      )}
      {error && (
        <Group gap={4} wrap="nowrap" align="flex-start" mt={2} pl={LABEL_OFFSET}>
          <Text className="selectable" fz="xs" c="var(--error-text)" style={{ flex: 1, minWidth: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {displayError ?? error}
          </Text>
          <CopyIconButton value={error} copyLabel={copyLabel} copiedLabel={copiedLabel} size="sm" />
        </Group>
      )}
    </Box>
  );
});
ExecutionStepRow.displayName = 'ExecutionStepRow';

export interface ExecutionResultPanelProps {
  steps: SkillInstance[];
  flowName: string;
  t: (k: string) => string;
}

export const ExecutionResultPanel: React.FC<ExecutionResultPanelProps> = React.memo(({
  steps, flowName, t,
}) => {
  const locale = useI18nStore((s) => s.locale);
  const executionLogs = useFlowStore((s) => s.executionLogs);
  const executionResult = useFlowStore((s) => s.executionResult);
  const flowRunning = useFlowStore((s) => s.selectedFlowId !== null && s.runningFlowIds.includes(s.selectedFlowId));
  const snapshot = useFlowStore((s) => (s.selectedFlowId ? s.runSnapshots[s.selectedFlowId] : undefined));
  const ranName = snapshot?.name ?? flowName;
  const ranSteps = snapshot?.steps ?? steps;
  const ranKeys = useMemo(() => new Map(snapshot?.steps.map((step) => [step.id, stepRunKey(step)])), [snapshot]);
  const stepsNow = useMemo(() => new Map(steps.map((step) => [step.id, step])), [steps]);
  const isChanged = (id: string): boolean => {
    const now = stepsNow.get(id);
    return ranKeys.has(id) && (!now || stepRunKey(now) !== ranKeys.get(id));
  };
  const copiedLabel = t('common.copied');
  const buildMarkdown = useCallback(
    () => buildFlowRunMarkdown(ranName, ranSteps, executionLogs, executionResult, t, locale),
    [ranName, ranSteps, executionLogs, executionResult, t, locale],
  );
  const copyAllClipboard = useCopyFeedback();
  const copyAll = copyAllClipboard.copy;
  const handleCopyAll = useCallback(() => {
    void copyAll(buildMarkdown());
  }, [copyAll, buildMarkdown]);
  const handleSave = useCallback(() => {
    void flowApi.exportFlowResult(buildMarkdown(), ranName);
  }, [buildMarkdown, ranName]);
  const latestLogByStep = useMemo(() => stepLogsById(executionLogs), [executionLogs]);
  return (
    <SectionCard>
      <Stack gap="sm">
        <Group justify="space-between" gap="xs" wrap="nowrap">
          <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
            <RotateCcwClock size={16} />
            <Text fz="sm" fw={600}>{t('flow.execution.result')}</Text>
          </Group>
          <Group gap={6} wrap="nowrap" style={{ flexShrink: 0 }}>
            <Button
              variant="default"
              size="compact-xs"
              c={copyAllClipboard.copied ? 'var(--success-text)' : undefined}
              onClick={handleCopyAll}
              leftSection={copyAllClipboard.copied ? <Check size={12} /> : <Copy size={12} />}
            >
              {copyAllClipboard.copied ? copiedLabel : t('flow.export.result.copyAll')}
            </Button>
            <Button
              variant="default"
              size="compact-xs"
              onClick={handleSave}
              leftSection={<Download size={12} />}
            >
              {t('flow.export.result.save')}
            </Button>
          </Group>
        </Group>
        <Stack gap="sm">
          {ranSteps.map((step) => {
            const log = latestLogByStep.get(step.id);
            if (!log) return null;
            if (step.type === 'comment' && !log.error) return null;
            return (
              <ExecutionStepRow
                key={step.id}
                step={step}
                status={log.status}
                output={log.output}
                note={log.note}
                runNote={stepProgressNote(log, flowRunning, t) ?? stepReadNote(step, log, t)}
                error={log.error}
                displayError={log.displayError}
                flowRunning={flowRunning}
                changedSince={isChanged(step.id)}
                t={t}
              />
            );
          })}
        </Stack>
      </Stack>
    </SectionCard>
  );
});
