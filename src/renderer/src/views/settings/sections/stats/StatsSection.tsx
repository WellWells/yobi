import React, { useCallback, useMemo, useState } from 'react';
import { Group, Stack, Text } from '@mantine/core';
import { SearchSection } from '../../FreezeWhileHidden';
import { ChartLine, Trash } from 'lucide-react';
import { SectionCard, SettingRow, ToggleSwitch } from '../../components';
import { AppButton } from '../../../../components/AppButton';
import { AppSegmentedControl } from '../../../../components/AppSegmentedControl';
import { EmptyState } from '../../../../components/EmptyState';
import { WebDialog } from '../../../../components/WebDialog';
import { useHandheld } from '../../../../hooks/useHandheld';
import { useAppStore } from '../../../../store/appStore';
import { useSavedFlows } from '../../../../store/useSavedFlows';
import { useFlowStore } from '../../../../store/useFlowStore';
import { useFlowOutlineStore } from '../../../../store/useFlowOutlineStore';
import { TAG_SETS } from '../../hooks/useSettingsNav';
import { useMetrics } from '../../hooks/useMetrics';
import { DEFAULT_RANGE_DAYS, RANGE_DAYS, SCOPES, aggregateStats, hasStoredStats } from './aggregate';
import type { StatsScope } from './aggregate';
import { ActivityCard } from './ActivityCard';
import { RequestsCard } from './RequestsCard';
import { TokensCard } from './TokensCard';
import { KeysCard } from './KeysCard';
import { ConversationCard } from './ConversationCard';
import { DownloadsCard } from './DownloadsCard';
import { FlowHealthCard, FlowTokensCard, StepIssuesCard, aggregateFlowStats, flowTokenStats } from './flow';
import type { StepRow } from './flow/aggregate';
import { flowTraceName } from '../../../../../../shared/flowTrace';

type Metrics = ReturnType<typeof useMetrics>;

interface Props {
  metrics: Metrics;
  t: (key: string) => string;
  showSection: (tags: readonly string[], category: 'stats') => boolean;
  sectionGap: number;
}

export const LiveStatsSection: React.FC<Omit<Props, 'metrics'>> = (props) => {
  const metrics = useMetrics();
  return <StatsSection metrics={metrics} {...props} />;
};

export const StatsSection = React.memo<Props>(({ metrics, t, showSection, sectionGap }) => {
  const { snapshot, flowSnapshot } = metrics;
  const [rangeDays, setRangeDays] = useState<number>(DEFAULT_RANGE_DAYS);
  const [scope, setScope] = useState<StatsScope>('all');
  const [confirmReset, setConfirmReset] = useState(false);
  const openLogsFiltered = useAppStore((state) => state.openLogsFiltered);
  const flows = useSavedFlows();

  const stats = useMemo(
    () => aggregateStats(snapshot, rangeDays, scope),
    [snapshot, rangeDays, scope],
  );

  const flowStats = useMemo(
    () => aggregateFlowStats(flowSnapshot, flows, rangeDays),
    [flowSnapshot, flows, rangeDays],
  );

  const tokenStats = useMemo(
    () => flowTokenStats(flowSnapshot, flows, rangeDays),
    [flowSnapshot, flows, rangeDays],
  );

  const inspectFailures = useCallback(() => openLogsFiltered(['error']), [openLogsFiltered]);
  const inspectStep = useCallback(
    (row: StepRow) => openLogsFiltered(['error', 'warning'], flowTraceName(row.flowName)),
    [openLogsFiltered],
  );

  const inspectAll = useCallback(() => openLogsFiltered(['error', 'warning']), [openLogsFiltered]);

  const setView = useAppStore((state) => state.setView);
  const selectFlow = useFlowStore((state) => state.selectFlow);
  const requestFind = useFlowOutlineStore((state) => state.requestFind);
  const openStep = useCallback((row: StepRow) => {
    selectFlow(row.flowId);
    setView('flow');
    requestFind({ flowId: row.flowId, target: { stepId: row.stepId }, query: '' });
  }, [selectFlow, setView, requestFind]);

  const openFlow = useCallback((flowId: string) => {
    selectFlow(flowId);
    setView('flow');
  }, [selectFlow, setView]);

  const flowTokens = <FlowTokensCard stats={tokenStats} t={t} onOpen={openFlow} />;

  const flowCards = (
    <>
      <FlowHealthCard stats={flowStats} t={t} onInspect={inspectStep} />
      <StepIssuesCard stats={flowStats} t={t} onInspect={inspectStep} onInspectAll={inspectAll} onOpenStep={openStep} />
      <DownloadsCard stats={stats} t={t} onInspectFailures={inspectFailures} />
    </>
  );

  const handleReset = useCallback(() => {
    setConfirmReset(false);
    void metrics.handleReset();
  }, [metrics]);

  const hasData = stats.runTotal > 0 || stats.requestTotal > 0
    || stats.tokens.input > 0 || stats.tokens.output > 0 || flowStats.totalRuns > 0
    || stats.downloadTotals.success + stats.downloadTotals.failure > 0;
  const canClear = hasStoredStats(snapshot, flowSnapshot);

  const handheld = useHandheld();
  const clearRow = (
    <Group justify="flex-end" gap={8} data-setting="action">
      <AppButton
        data-danger
        variant="outline"
        color="red"
        size="xs"
        leftSection={<Trash size={13} />}
        onClick={() => setConfirmReset(true)}
      >
        {t('settings.stats.reset')}
      </AppButton>
    </Group>
  );
  const clearButton = handheld ? <SectionCard>{clearRow}</SectionCard> : clearRow;

  return (
    <SearchSection shown={showSection(TAG_SETS.stats, 'stats')}>
      {}
      <SectionCard style={{ marginBottom: sectionGap }}>
        <SettingRow
          label={t('settings.stats.enable')}
          hint={t('settings.stats.hint')}
          control={<ToggleSwitch aria-label={t('settings.stats.enable')} checked={metrics.enabled} onChange={() => { void metrics.handleToggleEnabled(); }} />}
        />
      </SectionCard>

      {metrics.enabled && (
        <>
          {}
          <Group justify="space-between" align="center" wrap="wrap" gap={10} grow={handheld} preventGrowOverflow={false} style={{ marginBottom: sectionGap }}>
            <AppSegmentedControl
              value={scope}
              onChange={(value) => setScope(value as StatsScope)}
              options={SCOPES.map((name) => ({ value: name, label: t(`settings.stats.scope.${name}`) }))}
              fullWidth={handheld}
              size="xs"
            />
            <AppSegmentedControl
              value={String(rangeDays)}
              onChange={(value) => setRangeDays(Number(value))}
              options={RANGE_DAYS.map((days) => ({ value: String(days), label: t(`settings.stats.range.${days}`) }))}
              fullWidth={handheld}
              size="xs"
            />
          </Group>

          {hasData ? (
            <Stack gap={sectionGap}>
              <ActivityCard stats={stats} scope={scope} t={t} onInspectFailures={inspectFailures} />
              {}
              {scope === 'flow' && flowCards}
              <RequestsCard stats={stats} scope={scope} t={t} onInspectFailures={inspectFailures} />
              <TokensCard stats={stats} t={t} />
              {scope === 'flow' && flowTokens}
              <KeysCard stats={stats} instances={metrics.byokInstances} t={t} />
              <ConversationCard stats={metrics.conversationTokens} t={t} />
              {scope === 'all' && flowTokens}
              {scope === 'all' && flowCards}
              {snapshot?.since && (
                <Group gap={5} justify="center">
                  <Text fz="var(--font-size-sm)" c="dimmed">{t('settings.stats.since')}</Text>
                  <Text fz="var(--font-size-sm)" c="dimmed" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {snapshot.since}
                  </Text>
                </Group>
              )}
              {clearButton}
            </Stack>
          ) : (
            <Stack gap={sectionGap}>
              <SectionCard>
                <EmptyState icon={ChartLine} label={t('settings.stats.empty')} busy={snapshot === null} />
              </SectionCard>
              {canClear && clearButton}
            </Stack>
          )}
        </>
      )}
      {}
      {!metrics.enabled && canClear && clearButton}

      <WebDialog
        open={confirmReset}
        danger
        title={t('settings.stats.reset.confirm.title')}
        description={t('settings.stats.reset.confirm.body')}
        confirmText={t('settings.stats.reset.confirm.submit')}
        cancelText={t('dialog.cancel')}
        onConfirm={handleReset}
        onCancel={() => setConfirmReset(false)}
      />
    </SearchSection>
  );
});
StatsSection.displayName = 'StatsSection';
