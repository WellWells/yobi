import React, { useState } from 'react';
import { Box, Collapse, Group, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { ChevronRight, CircleCheck, TriangleExclamationPoint } from 'lucide-react';
import { SectionCard, SectionTitle } from '../../../components';
import { AppButton } from '../../../../../components/AppButton';
import { EmptyState } from '../../../../../components/EmptyState';
import { formatRunTimeShort, formatTimeOfDay } from '../../../../../../../shared/flowSchedule';
import { fillTemplate } from '../../../../../../../shared/fillTemplate';
import { toIsoDate } from '../../../../../../../shared/localTime';
import type { FlowErrorReason } from '../../../../../../../shared/flowMetrics';
import { HelpDot } from '../parts';
import { OUTCOME_TEXT } from '../colors';
import { formatShare } from '../aggregate';
import { useStepLabelParts } from './stepLabel';
import type { FlowStatsAggregate, IncidentRow, StepRow } from './aggregate';
import type { FailureStatus } from './incidents';
import classes from '../stats.module.css';

/** Long enough to show a pattern, short enough that the worst offender still leads. */
const TOP_ISSUES = 6;
const MAX_MESSAGES = 5;

/** The chevron and the gap after it; what a row expands to starts where its title does. */
const CHEVRON_SIZE = 14;
const CHEVRON_GAP = 7;

type Translate = (key: string) => string;

interface Props {
  stats: FlowStatsAggregate;
  t: Translate;
  /** Opens the log on the step's flow. */
  onInspect: (row: StepRow) => void;
  /** Opens the log on every flow. */
  onInspectAll: () => void;
}

const STATUS_COLOR: Record<FailureStatus, string> = {
  ongoing: OUTCOME_TEXT.failure,
  sporadic: OUTCOME_TEXT.timeout,
  recovered: 'dimmed',
};

const NUMERIC: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' };

function timeLabel(at: string, t: Translate): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? '' : formatRunTimeShort(t, date);
}

interface FailureRowProps {
  title: string;
  detail: string | null;
  status: FailureStatus | null;
  count: string;
  second: React.ReactNode;
  t: Translate;
  children: React.ReactNode;
}

/**
 * One failure, opening in place: the log is a step further, and holds a few days where the
 * statistics hold thirty.
 */
const FailureRow: React.FC<FailureRowProps> = ({ title, detail, status, count, second, t, children }) => {
  const [opened, setOpened] = useState(false);
  return (
    <Box className={classes.keyRow}>
      <UnstyledButton
        onClick={() => setOpened((current) => !current)}
        aria-expanded={opened}
        w="100%"
        px={6}
        py={10}
        className={classes.legendAction}
        style={{ borderRadius: 'var(--radius)', display: 'block' }}
      >
        <Group gap={CHEVRON_GAP} wrap="nowrap" align="flex-start">
          <Box
            c="dimmed"
            mt={4}
            style={{
              display: 'flex',
              flexShrink: 0,
              transform: opened ? 'rotate(90deg)' : undefined,
              transition: 'transform 0.15s ease',
            }}
          >
            <ChevronRight size={CHEVRON_SIZE} />
          </Box>
          <Stack gap={4} flex={1} miw={0}>
            <Group justify="space-between" gap={12} wrap="nowrap">
              <Group gap={7} wrap="nowrap" miw={0}>
                <Text fz="var(--font-size-base)" fw={600} c="var(--mantine-color-text)" truncate>{title}</Text>
                {detail && <Text fz="var(--font-size-sm)" c="dimmed" truncate>{detail}</Text>}
              </Group>
              {status && (
                <Text fz="var(--font-size-sm)" fw={600} c={STATUS_COLOR[status]} style={{ flexShrink: 0 }}>
                  {t(`settings.stats.flow.status.${status}`)}
                </Text>
              )}
            </Group>
            <Group justify="space-between" gap={12} wrap="nowrap">
              <Group gap={10} wrap="nowrap" miw={0}>{second}</Group>
              <Text fz="var(--font-size-sm)" c="var(--mantine-color-text)" style={{ ...NUMERIC, flexShrink: 0 }}>
                {count}
              </Text>
            </Group>
          </Stack>
        </Group>
      </UnstyledButton>
      <Collapse expanded={opened}>
        <Stack gap={10} pl={6 + CHEVRON_SIZE + CHEVRON_GAP} pr={6} pt={2} pb={12} align="flex-start">
          {children}
        </Stack>
      </Collapse>
    </Box>
  );
};

const DetailBlock: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <Box w="100%">
    <Text fz="var(--font-size-sm)" c="dimmed" mb={2}>{label}</Text>
    {children}
  </Box>
);

const LogButton: React.FC<{ t: Translate; onClick: () => void }> = ({ t, onClick }) => (
  <AppButton variant="default" size="xs" onClick={onClick}>{t('settings.stats.flow.viewLog')}</AppButton>
);

const IssueRow: React.FC<{ row: StepRow; t: Translate; onInspect: (row: StepRow) => void }> = ({ row, t, onInspect }) => {
  const { title, skill } = useStepLabelParts(row.label, row.type, t);
  // What the row says it is: the newest message of the reason it is listed under.
  const shown = row.messages.find((sample) => sample.reason === row.ownReason) ?? row.messages[0];
  const reasons = (Object.entries(row.reasons) as [FlowErrorReason, number][]).sort((a, b) => b[1] - a[1]);
  const failingDays = row.days.filter((day) => day.failures > 0);
  // The days and reasons below count these too, so without saying so they would not add up to the row.
  const shared = row.failures - row.ownFailures;
  return (
    <FailureRow
      title={row.flowName}
      detail={skill ? `${title} · ${skill}` : title}
      status={row.status}
      count={fillTemplate(t('settings.stats.flow.failedOf'), {
        failures: row.ownFailures.toLocaleString(),
        runs: row.runs.toLocaleString(),
        share: formatShare(row.ownFailures, row.runs),
      })}
      second={(
        <>
          {row.ownReason && (
            <Text fz="var(--font-size-sm)" c="dimmed" style={{ flexShrink: 0 }}>
              {t(`settings.stats.flow.reason.${row.ownReason}`)}
            </Text>
          )}
          {shown?.message && (
            // The whole sample on hover: the row cuts it, and the log may no longer hold that run.
            <Tooltip label={shown.message} multiline maw={420} openDelay={400}>
              <Text fz="var(--font-size-sm)" c="dimmed" truncate>{shown.message}</Text>
            </Tooltip>
          )}
        </>
      )}
      t={t}
    >
      {shared > 0 && (
        <Text fz="var(--font-size-sm)" c="dimmed">
          {fillTemplate(t('settings.stats.flow.detail.shared'), { count: shared.toLocaleString() })}
        </Text>
      )}
      <DetailBlock label={t('settings.stats.flow.detail.days')}>
        <Group gap="4px 16px">
          {failingDays.map((day) => (
            <Text key={day.date} fz="var(--font-size-sm)" c="var(--mantine-color-text)" style={NUMERIC}>
              {fillTemplate(t('settings.stats.flow.detail.day'), {
                date: day.date.slice(5).replace('-', '/'),
                failures: day.failures.toLocaleString(),
                runs: (day.ok + day.failures).toLocaleString(),
              })}
            </Text>
          ))}
        </Group>
      </DetailBlock>
      {reasons.length > 1 && (
        <DetailBlock label={t('settings.stats.flow.detail.reasons')}>
          <Group gap="4px 16px">
            {reasons.map(([reason, count]) => (
              <Text key={reason} fz="var(--font-size-sm)" c="var(--mantine-color-text)" style={NUMERIC}>
                {`${t(`settings.stats.flow.reason.${reason}`)} ${count.toLocaleString()}`}
              </Text>
            ))}
          </Group>
        </DetailBlock>
      )}
      {row.messages.length > 0 && (
        <DetailBlock label={t('settings.stats.flow.detail.messages')}>
          {row.messages.slice(0, MAX_MESSAGES).map((sample) => (
            <Group key={sample.message} gap={10} wrap="nowrap" align="baseline">
              <Text fz="var(--font-size-sm)" c="dimmed" style={{ ...NUMERIC, flexShrink: 0 }}>{timeLabel(sample.at, t)}</Text>
              <Text fz="var(--font-size-sm)" c="var(--mantine-color-text)" style={{ overflowWrap: 'anywhere' }}>{sample.message}</Text>
            </Group>
          ))}
        </DetailBlock>
      )}
      <LogButton t={t} onClick={() => onInspect(row)} />
    </FailureRow>
  );
};

/** `11/24 05:00–12:00`, with the second date only when it is another day. */
function spanLabel({ from, to }: IncidentRow, t: Translate): string {
  const end = toIsoDate(from) === toIsoDate(to)
    ? formatTimeOfDay(to.getHours(), to.getMinutes())
    : formatRunTimeShort(t, to);
  return `${formatRunTimeShort(t, from)}–${end}`;
}

const IncidentLine: React.FC<{ row: IncidentRow; t: Translate; onInspectAll: () => void }> = ({ row, t, onInspectAll }) => (
  <FailureRow
    title={fillTemplate(t('settings.stats.flow.incident.title'), { count: row.flows.length.toLocaleString() })}
    detail={spanLabel(row, t)}
    status={row.status}
    count={fillTemplate(t('settings.stats.flow.incident.count'), { count: row.failures.toLocaleString() })}
    second={(
      <Text fz="var(--font-size-sm)" c="dimmed" truncate>
        {`${t(`settings.stats.flow.reason.${row.reason}`)} · ${t('settings.stats.flow.incident.hint')}`}
      </Text>
    )}
    t={t}
  >
    <Group gap="4px 16px">
      {row.flows.map((flow) => (
        <Text key={flow.flowId} fz="var(--font-size-sm)" c="var(--mantine-color-text)" style={NUMERIC}>
          {`${flow.name} ${flow.failures.toLocaleString()}`}
        </Text>
      ))}
    </Group>
    <LogButton t={t} onClick={onInspectAll} />
  </FailureRow>
);

export const StepIssuesCard: React.FC<Props> = ({ stats, t, onInspect, onInspectAll }) => {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? stats.issues : stats.issues.slice(0, TOP_ISSUES);
  // Still going on outranks everything; one that is over waits below the steps that need looking at.
  const open = stats.incidents.filter((row) => row.status !== 'recovered');
  const over = stats.incidents.filter((row) => row.status === 'recovered');
  const incidentLine = (row: IncidentRow): React.ReactNode => (
    <IncidentLine key={`${row.reason}:${row.from.getTime()}`} row={row} t={t} onInspectAll={onInspectAll} />
  );
  return (
    <SectionCard>
      <Group gap={7} align="center" mb={10} wrap="nowrap">
        <SectionTitle
          icon={<TriangleExclamationPoint size={15} />}
          label={t('settings.stats.flow.issues.title')}
          mb={0}
        />
        <HelpDot hint={t('settings.stats.flow.issues.hint')} />
      </Group>

      <Group gap={16} wrap="wrap" mb={stats.totalFailures > 0 ? 4 : 10}>
        <Group gap={5} wrap="nowrap">
          <Text
            fz="var(--font-size-xl)"
            fw={700}
            c={stats.totalFailures > 0 ? OUTCOME_TEXT.timeout : 'var(--mantine-color-text)'}
            style={NUMERIC}
          >
            {stats.totalFailures.toLocaleString()}
          </Text>
          <Text fz="var(--font-size-sm)" c="dimmed">{t('settings.stats.flow.failures')}</Text>
        </Group>
        <Group gap={5} wrap="nowrap">
          <Text fz="var(--font-size-sm)" c="dimmed">{t('settings.stats.flow.degraded')}</Text>
          <Text fz="var(--font-size-sm)" fw={600} c="var(--mantine-color-text)" style={NUMERIC}>
            {stats.degradedRuns.toLocaleString()}
          </Text>
          <HelpDot hint={t('settings.stats.flow.degraded.hint')} />
        </Group>
      </Group>

      {stats.totalFailures > 0 ? (
        <Box>
          {open.map(incidentLine)}
          {shown.map((row) => (
            <IssueRow key={`${row.flowId}:${row.stepId}`} row={row} t={t} onInspect={onInspect} />
          ))}
          {over.map(incidentLine)}
          {stats.issues.length > TOP_ISSUES && (
            <Group justify="center" pt={10}>
              <AppButton variant="subtle" size="xs" onClick={() => setShowAll((current) => !current)}>
                {showAll
                  ? t('settings.stats.flow.showLess')
                  : fillTemplate(t('settings.stats.flow.showAll'), { count: stats.issues.length.toLocaleString() })}
              </AppButton>
            </Group>
          )}
        </Box>
      ) : (
        <EmptyState icon={CircleCheck} label={t('settings.stats.flow.issues.empty')} />
      )}
    </SectionCard>
  );
};
