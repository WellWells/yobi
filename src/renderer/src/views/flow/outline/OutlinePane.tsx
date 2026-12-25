import React, { useDeferredValue, useEffect, useMemo } from 'react';
import { Box, Overlay, Stack } from '@mantine/core';
import { useShallow } from 'zustand/react/shallow';
import type { ProgressState } from '../../../components/ProgressMark';
import { AppSegmentedControl } from '../../../components/AppSegmentedControl';
import { useFlowAssistStore, type OutlineTab } from '../../../store/useFlowAssistStore';
import { useFlowOutlineStore } from '../../../store/useFlowOutlineStore';
import { useFlowStore } from '../../../store/useFlowStore';
import { useShortcutAction } from '../../../shortcuts/useShortcutAction';
import { BACKDROP_OPACITY } from '../../../theme/mantineTheme';
import { computerIsMac } from '../../../utils/computerPlatform';
import { isComposingKey } from '../../../utils/imeKeys';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import type { FlowDefinition } from '../../../../../shared/types';
import { stepMark } from '../ExecutionResultPanel';
import { triggerFact } from '../flowHomeModel';
import { RUN_SPOT_LABEL_KEY, runSpot, stepLogsById } from '../flowRunExport';
import { FlowAssistPanel } from '../assist/FlowAssistPanel';
import { FlowOutline } from './FlowOutline';
import { useFindMove } from './findMove';
import { collectStepIssues } from './stepIssues';
import { ResizeHandle } from '../../../components/ResizeHandle';

export const OUTLINE_BESIDE_MIN_WIDTH = 880;

interface OutlinePaneProps {
  flow: FlowDefinition;
  t: (key: string) => string;
  narrow: boolean;
  width: number;
  widthLimits: { min: number; max: number };
}

export const OutlinePane: React.FC<OutlinePaneProps> = ({ flow: draft, t, narrow, width, widthLimits }) => {
  const flow = useDeferredValue(draft);
  const { open, drawerOpen, setDrawerOpen, prune } = useFlowOutlineStore(useShallow((s) => ({
    open: s.open, drawerOpen: s.drawerOpen, setDrawerOpen: s.setDrawerOpen, prune: s.prune,
  })));
  const shown = narrow ? drawerOpen : open;
  const setWidth = useFlowOutlineStore((s) => s.setWidth);

  const stepIdsKey = flow.steps.map((step) => step.id).join('\n');
  useEffect(() => {
    prune(flow.id, new Set(stepIdsKey ? stepIdsKey.split('\n') : []));
  }, [flow.id, stepIdsKey, prune]);

  const focusSearch = useFlowOutlineStore((s) => s.focusSearch);
  const setOpen = useFlowOutlineStore((s) => s.setOpen);
  useEffect(() => {
    if (focusSearch === 0) return;
    useFlowAssistStore.getState().setTab('steps');
    if (narrow) setDrawerOpen(true);
    else if (!useFlowOutlineStore.getState().open) setOpen(true);
  }, [focusSearch]);

  useEffect(() => { setDrawerOpen(false); }, [flow.id, narrow, setDrawerOpen]);

  useEffect(() => { useFlowOutlineStore.getState().keepSearchOf(draft.id); }, [draft.id]);
  const moveFind = useFindMove(draft.id, t);
  const findAgain = (delta: 1 | -1): void => {
    if (moveFind(delta) && narrow) setDrawerOpen(false);
  };
  useShortcutAction('flow.findNext', () => findAgain(1), 'flow');
  useShortcutAction('flow.findPrevious', () => findAgain(-1), 'flow');
  useEffect(() => {
    if (!narrow || !drawerOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || isComposingKey(event) || event.defaultPrevented) return;
      setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [narrow, drawerOpen, setDrawerOpen]);

  const executionLogs = useFlowStore((s) => s.executionLogs);
  const flowRunning = useFlowStore((s) => s.runningFlowIds.includes(flow.id));
  const byStep = useMemo(() => stepLogsById(executionLogs.filter((log) => log.flowId === flow.id)), [executionLogs, flow.id]);
  const runStates = useMemo(() => {
    const states = new Map<string, ProgressState>();
    byStep.forEach((log, id) => states.set(id, stepMark(log.status, flowRunning, log.error)));
    return states;
  }, [byStep, flowRunning]);
  const runSummary = useMemo(() => {
    if (byStep.size === 0) return null;
    const spot = runSpot(flow.steps, byStep, flowRunning);
    if (!spot) return t(flowRunning ? 'flow.outline.run.active' : 'flow.outline.run.done');
    return fillTemplate(t(RUN_SPOT_LABEL_KEY[spot.kind]), { step: String(spot.position) });
  }, [byStep, flow.steps, flowRunning, t]);

  const { tab, setTab } = useFlowAssistStore(useShallow((s) => ({ tab: s.tab, setTab: s.setTab })));
  const issues = useMemo(() => (shown && tab === 'steps' ? collectStepIssues(flow, t) : new Map()), [shown, tab, flow, t]);
  const triggerSummary = useMemo(() => [flow.trigger, ...(flow.extraTriggers ?? [])]
    .map((trigger) => triggerFact(trigger, t, computerIsMac)).join(' · '), [flow.trigger, flow.extraTriggers, t]);

  if (!shown) return null;
  const outline = (
    <Stack gap={0} h="100%" miw={0}>
      <Box px={8} pt={8}>
        <AppSegmentedControl
          quiet
          size="xs"
          value={tab}
          onChange={(value) => setTab(value as OutlineTab)}
          options={[
            { value: 'steps', label: t('flow.outline.tab.steps') },
            { value: 'assist', label: t('flow.assist.tab') },
          ]}
        />
      </Box>
      <Box flex={1} miw={0} style={{ minHeight: 0 }}>
        {tab === 'assist' ? (
          <FlowAssistPanel flow={draft} t={t} />
        ) : (
          <FlowOutline
            flow={flow}
            flowId={draft.id}
            t={t}
            issues={issues}
            runStates={runStates}
            runSummary={runSummary}
            triggerSummary={triggerSummary}
            onPicked={narrow ? () => setDrawerOpen(false) : undefined}
          />
        )}
      </Box>
    </Stack>
  );
  return (
    <>
      <Box
        component="aside"
        aria-label={t('flow.outline.title')}
        data-outline-drawer={narrow ? '' : undefined}
        w={width}
        h="100%"
        bg="var(--mantine-color-body)"
        style={narrow
          ? { position: 'absolute', top: 0, right: 0, bottom: 0, zIndex: 5, boxShadow: 'var(--mantine-shadow-md)' }
          : { position: 'relative', flexShrink: 0, borderLeft: '1px solid var(--mantine-color-default-border)' }}
      >
        <ResizeHandle edge="left" width={width} {...widthLimits} onResize={setWidth} label={t('flow.outline.title')} />
        {outline}
      </Box>
      {narrow && (
        <Overlay backgroundOpacity={BACKDROP_OPACITY} zIndex={4} onClick={() => setDrawerOpen(false)} data-outline-backdrop="" />
      )}
    </>
  );
};
