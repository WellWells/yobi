import React, { useState } from 'react';
import { Box, Stack, Text, UnstyledButton } from '@mantine/core';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useI18nStore } from '../store/i18nStore';
import type { AgentTraceTurn } from '../store/useAgentRunStore';
import { ResearchChecklist } from './ResearchChecklist';
import { ResearchResults } from './ResearchResults';
import {
  LABEL_OFFSET,
  PROGRESS_ROW_STYLE,
  ProgressMark,
  type ProgressState,
} from './ProgressMark';
import { AGENT_HELP_TOOL, IDENTIFIER, namesToolId, stepParam, withoutUnseen } from '../../../shared/agentStepLabel';
import { fillTemplate } from '../../../shared/fillTemplate';
import { AGENT_NOTE_TOOL } from '../../../shared/types';
import { subagentStepLine, subagentStepMark, traceToolLabel } from '../utils/agentTrace';

export { traceToolLabel };

const SUBLINE_STYLE = {
  fontSize: 'var(--font-size-xs)',
  color: 'var(--mantine-color-dimmed)',
  whiteSpace: 'nowrap' as const,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

const ROW_PARAM_STYLE = { ...SUBLINE_STYLE, minWidth: 0, flexShrink: 100 };

function readableThought(turn: AgentTraceTurn): string {
  const line = withoutUnseen(turn.thought ?? '').trim();
  return readsLikeProgram(line, turn) ? '' : line;
}

function readsLikeProgram(line: string, turn: AgentTraceTurn): boolean {
  return IDENTIFIER.test(line) || namesToolId(line, turn.tool?.replace(/^mcp:/, '') ?? '');
}

const JSON_TEXT = /^[[{]\s*["{[\]}]/;

function readablePreview(turn: AgentTraceTurn): string {
  const line = withoutUnseen(turn.preview ?? '').trim();
  if (turn.tool === AGENT_HELP_TOOL || turn.tool === AGENT_NOTE_TOOL || JSON_TEXT.test(line)) return '';
  const failure = line.startsWith('ERROR:');
  if (failure && turn.status !== 'error') return '';
  const shown = failure ? line.replace(/^ERROR:\s*/, '').split(/(?<=[.!?])\s/, 1)[0] : line;
  return readsLikeProgram(shown, turn) ? '' : shown;
}

export function stageLine(turn: AgentTraceTurn, t: (key: string) => string): string {
  if (!turn.stage) return '';
  return fillTemplate(t(`agent.stage.${turn.stage.label}`), { detail: turn.stage.detail ?? '' });
}

export type TraceDetailLine =
  | { kind: 'text'; text: string }
  | { kind: 'subagent'; text: string; mark?: ProgressState };

export function detailLines(turn: AgentTraceTurn, t: (key: string) => string): TraceDetailLine[] {
  const lines: TraceDetailLine[] = [];
  const thought = readableThought(turn);
  if (thought) lines.push({ kind: 'text', text: thought });
  for (const step of turn.subagentSteps ?? []) {
    const mark = subagentStepMark(step, turn.status);
    lines.push({ kind: 'subagent', text: subagentStepLine(step, t), ...(mark ? { mark } : {}) });
  }
  if (turn.notRun) {
    lines.push({ kind: 'text', text: t('agent.trace.notRun.limit') });
    return lines;
  }
  const preview = readablePreview(turn);
  if (preview) lines.push({ kind: 'text', text: fillTemplate(t('agent.trace.result'), { preview }) });
  return lines;
}

export function subLines(turn: AgentTraceTurn, t: (key: string) => string): string[] {
  return detailLines(turn, t).map((line) => line.text);
}

const SUBAGENT_LINE_STYLE = { ...PROGRESS_ROW_STYLE, maxWidth: '100%' };
const SUBAGENT_TEXT_STYLE = { ...SUBLINE_STYLE, minWidth: 0 };

function DetailLine({ line }: { line: TraceDetailLine }) {
  if (line.kind === 'text' || !line.mark) {
    return <Text component="span" pl={LABEL_OFFSET} title={line.text} style={SUBLINE_STYLE}>{line.text}</Text>;
  }
  return (
    <Box pl={LABEL_OFFSET} data-subagent-step={line.mark} style={SUBAGENT_LINE_STYLE}>
      <ProgressMark state={line.mark} />
      <Text component="span" title={line.text} style={SUBAGENT_TEXT_STYLE}>{line.text}</Text>
    </Box>
  );
}

export function AgentTraceRow({ turn }: { turn: AgentTraceTurn }) {
  const t = useI18nStore((state) => state.t);
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const mark: ProgressState = turn.notRun ? 'skipped'
    : turn.status === 'ok' ? 'done' : turn.status === 'error' ? 'failed' : 'active';
  const param = turn.tool === AGENT_NOTE_TOOL
    ? withoutUnseen(turn.preview ?? '').trim()
    : turn.tool ? stepParam(turn.tool, turn.config) : undefined;
  const stage = stageLine(turn, t);
  const lines = detailLines(turn, t);
  const hasDetails = lines.length > 0 || Boolean(turn.research);
  const open = hasDetails && (userOpen ?? (turn.status === 'running' && Boolean(turn.research || turn.subagentSteps)));
  const label = turn.doing
    ?? (turn.tool ? traceToolLabel(turn.tool, turn.config, t) : undefined)
    ?? (turn.provider
      ? fillTemplate(t('agent.trace.asking'), { provider: turn.provider })
      : t('agent.trace.thinking'));

  const row = (
    <>
      <ProgressMark state={mark} />
      <Text component="span" truncate title={label} style={{ fontSize: 'var(--font-size-xs)', fontWeight: 500, minWidth: 0 }}>
        {label}
      </Text>
      {param && <Text component="span" title={param} style={ROW_PARAM_STYLE}>{param}</Text>}
      {hasDetails && (open
        ? <ChevronDown size={12} color="var(--mantine-color-dimmed)" style={{ flexShrink: 0 }} />
        : <ChevronRight size={12} color="var(--mantine-color-dimmed)" style={{ flexShrink: 0 }} />)}
    </>
  );

  return (
    <Stack gap={1} style={{ minWidth: 0 }}>
      {hasDetails ? (
        <UnstyledButton aria-expanded={open} onClick={() => setUserOpen(!open)} style={{ ...PROGRESS_ROW_STYLE, maxWidth: '100%' }}>
          {row}
        </UnstyledButton>
      ) : (
        <Box style={PROGRESS_ROW_STYLE}>{row}</Box>
      )}
      {stage && <Text component="span" pl={LABEL_OFFSET} style={SUBLINE_STYLE}>{stage}</Text>}
      {open && lines.map((line, index) => <DetailLine key={`${index}-${line.text}`} line={line} />)}
      {open && turn.research && (
        <Stack gap={2} pl={LABEL_OFFSET} style={{ minWidth: 0 }}>
          {}
          {turn.research.phases.length > 0 && (
            <ResearchChecklist progress={turn.research} ended={turn.status === 'ok' || turn.status === 'error'} t={t} />
          )}
          {turn.research.searches?.length ? <ResearchResults searches={turn.research.searches} t={t} /> : null}
        </Stack>
      )}
    </Stack>
  );
}

export const AgentTraceRows: React.FC<{ trace: AgentTraceTurn[] }> = ({ trace }) => (
  <Box style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
    {trace.map((turn) => (
      <AgentTraceRow key={turn.turn} turn={turn} />
    ))}
  </Box>
);
