import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActionIcon, Badge, Box, Flex, Group, Loader, Stack, Text, Tooltip, UnstyledButton, rem,
} from '@mantine/core';
import { Menu } from '../../components/AppMenu';
import { useMergedRef } from '@mantine/hooks';
import {
  ArrowDown, ArrowUp, Copy, EllipsisVertical, OctagonX, Play, RotateCcw, RotateCcwClock, Save, Sparkles, Square, TableOfContents, Trash,
  TriangleExclamationPoint, Upload,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useFlowStore } from '../../store/useFlowStore';
import { useFlowOutlineStore } from '../../store/useFlowOutlineStore';
import { useFlowAssistStore } from '../../store/useFlowAssistStore';
import { useWidthBelow } from '../../hooks/useWidthBelow';
import { useElementWidth } from '../../hooks/useElementWidth';
import { useRowWordsFit } from '../../hooks/useRowWordsFit';
import { useSystemTextScale } from '../../styles/systemTextScale';
import { FLOW_SECTION_IDS, locateStep } from './outline/locateStep';
import { noteEditorFocus } from './outline/FlowOutline';
import { OUTLINE_BESIDE_MIN_WIDTH, OutlinePane } from './outline/OutlinePane';
import { outlineWidthLimits } from './outline/outlineWidth';
import { EDITOR_WIDE_MIN_WIDTH, editorColumnWidth } from './editorColumn';
import { AppTextarea } from '../../components/AppTextarea';
import { DangerMenuItem } from '../../components/DangerMenuItem';
import { TooltipTarget } from '../../components/TooltipTarget';
import { RenameInput } from '../../components/RenameInput';
import { flowAiSource } from '../../../../shared/aiName';
import { HANDHELD_ROW, PANEL_TOOLBAR_PY, ROUND_BUTTON } from '../../components/PanelToolbar';
import { CAPTION_RIGHT, CAPTION_ROW, captionPad } from '../../components/titlebar/constants';
import { SidebarDrawerButton } from '../../components/SidebarDrawer';
import { useHandheld } from '../../hooks/useHandheld';
import { useNarrowWindow } from '../../hooks/useNarrowWindow';
import { FlowBandButton } from './FlowBandButton';
import { SectionCard } from '../../components/SectionCard';
import { ExecutionResultPanel } from './ExecutionResultPanel';
import { FlowStepsCard } from './FlowStepsCard';
import { FlowVariablesPanel } from './FlowVariablesPanel';
import { TriggerEditor } from './TriggerEditor';
import { FlowVersionsDialog } from './FlowVersionsDialog';
import { runSkillAddHook } from './skillAddHooks';
import { RUN_SPOT_LABEL_KEY, runSpot, stepLogsById, type RunSpot } from './flowRunExport';
import { flowDiffersFromSaved } from './flowDirty';
import type { FlowDefinition, FlowVariable, SkillType } from '../../../../shared/types';
import { useShortcutAction } from '../../shortcuts/useShortcutAction';
import { fillTemplate } from '../../../../shared/fillTemplate';

const RunSpotButton: React.FC<{ spot: RunSpot; compact: boolean; t: (k: string) => string }> = ({ spot, compact, t }) => {
  const failed = spot.kind === 'failed';
  const label = fillTemplate(t(RUN_SPOT_LABEL_KEY[spot.kind]), { step: String(spot.position) });
  const scroll = (): void => {
    locateStep(spot.stepId, { expand: true });
  };
  return (
    <Tooltip label={label} position="bottom" disabled={!compact}>
      <UnstyledButton onClick={scroll} aria-label={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
        {failed && <TriangleExclamationPoint size={14} color="var(--error-text)" />}
        {spot.kind === 'running' && <Loader size={12} />}
        {spot.kind === 'stopped' && <OctagonX size={14} color="var(--text-muted)" />}
        {!compact && (
          <Text fz="xs" c={failed ? 'var(--error-text)' : 'var(--text-muted)'} style={{ whiteSpace: 'nowrap' }}>{label}</Text>
        )}
      </UnstyledButton>
    </Tooltip>
  );
};

export interface FlowEditorProps {
  flow: FlowDefinition;
  t: (k: string) => string;
  onDelete: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
}

export const FlowEditor: React.FC<FlowEditorProps> = ({
  flow, t, onDelete, onDuplicate, onExport, onMoveUp, onMoveDown, canMoveUp, canMoveDown,
}) => {
  const {
    updateFlow, saveFlow, executeFlow, abortFlow, addStep, isExecuting, runningFlowIds, restoreFlow, savedFlows,
  } = useFlowStore(
    useShallow((s) => ({
      updateFlow: s.updateFlow,
      saveFlow: s.saveFlow,
      executeFlow: s.executeFlow,
      abortFlow: s.abortFlow,
      addStep: s.addStep,
      isExecuting: s.isExecuting,
      runningFlowIds: s.runningFlowIds,
      restoreFlow: s.restoreFlow,
      savedFlows: s.savedFlows,
    })),
  );
  const hasExecutionLogs = useFlowStore((s) => s.executionLogs.length > 0);
  const isThisRunning = runningFlowIds.includes(flow.id);
  const spot = useFlowStore(useShallow((s) => runSpot(
    flow.steps,
    stepLogsById(s.executionLogs.filter((log) => log.flowId === flow.id)),
    s.runningFlowIds.includes(flow.id),
  )));
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [outlineRef, outlineNarrow] = useWidthBelow(OUTLINE_BESIDE_MIN_WIDTH);
  const [columnRef, columnNarrow] = useWidthBelow(EDITOR_WIDE_MIN_WIDTH);
  const [sizeRef, editorWidth] = useElementWidth();
  const rootRef = useMergedRef(outlineRef, columnRef, sizeRef);
  const column = editorColumnWidth(!columnNarrow);
  const preferredOutlineWidth = useFlowOutlineStore((s) => s.width);
  const textScale = useSystemTextScale();
  const widthLimits = outlineWidthLimits(editorWidth, outlineNarrow, textScale);
  const outlineWidth = Math.min(widthLimits.max, Math.max(widthLimits.min, preferredOutlineWidth));
  const { outlineOpen, setOutlineOpen, drawerOpen, setDrawerOpen } = useFlowOutlineStore(useShallow((s) => ({
    outlineOpen: s.open, setOutlineOpen: s.setOpen, drawerOpen: s.drawerOpen, setDrawerOpen: s.setDrawerOpen,
  })));
  const { assistTab, setAssistTab, requestAssistFocus } = useFlowAssistStore(useShallow((s) => ({
    assistTab: s.tab, setAssistTab: s.setTab, requestAssistFocus: s.requestInputFocus,
  })));
  const outlineBeside = outlineOpen && !outlineNarrow;
  const outlineShown = outlineNarrow ? drawerOpen : outlineOpen;
  const toggleOutline = (): void => {
    if (outlineNarrow) setDrawerOpen(!drawerOpen);
    else setOutlineOpen(!outlineOpen);
  };
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [isPinned, setIsPinned] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const savedFlow = savedFlows[flow.id];
  const isDirty = useMemo(() => flowDiffersFromSaved(flow, savedFlow), [flow, savedFlow]);

  useLayoutEffect(() => {
    viewportRef.current?.scrollTo({ top: 0 });
  }, [flow.id]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    const viewport = viewportRef.current;
    if (!sentinel || !viewport) return;
    const observer = new IntersectionObserver(
      ([entry]) => setIsPinned(!(entry?.isIntersecting ?? true)),
      { root: viewport, threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  const handleSave = useCallback(async () => { await saveFlow(flow, undefined, true); }, [flow, saveFlow]);
  const handleRestore = useCallback(() => { restoreFlow(flow.id); }, [flow.id, restoreFlow]);
  const handleRun = useCallback(async () => {
    await saveFlow(flow);
    await executeFlow(flow.id);
  }, [flow, saveFlow, executeFlow]);
  const handleStop = useCallback(() => { void abortFlow(flow.id); }, [abortFlow, flow.id]);
  const [bandSizeRef, bandWidth] = useElementWidth();
  const bandRowRef = useRef<HTMLDivElement>(null);
  const bandRef = useMergedRef(bandSizeRef, bandRowRef);
  const narrowWindow = useNarrowWindow();
  const handheld = useHandheld();
  const splitBand = narrowWindow && !handheld && editorWidth > 0 && editorWidth < 600 * textScale;
  const iconsOnly = handheld || splitBand;
  const bandWords = [spot && `${spot.kind} ${spot.position}`, isDirty, isThisRunning, t('flow.runFlow'), textScale].join('|');
  const wordsFit = useRowWordsFit(bandRowRef, iconsOnly ? 0 : bandWidth, bandWords);
  const compact = iconsOnly || !wordsFit;

  useShortcutAction('flow.save', () => {
    if (isDirty) void handleSave();
  }, 'flow');

  const handleAddStep = useCallback((type: SkillType) => {
    const id = addStep(flow.id, type);
    runSkillAddHook(type);
    if (id) locateStep(id);
  }, [addStep, flow.id]);
  const handleVariablesChange = useCallback((variables: FlowVariable[]) => {
    updateFlow({ ...flow, variables });
  }, [flow, updateFlow]);

  const aside = outlineBeside ? `${outlineWidth}px` : '0px';
  const columnPx = rem(column);
  const assistShown = outlineShown && assistTab === 'assist';
  const outlineLabel = t(outlineShown && !assistShown ? 'flow.outline.hide' : 'flow.outline.show');
  const toggleAssist = (): void => {
    if (assistShown) {
      toggleOutline();
      return;
    }
    setAssistTab('assist');
    if (!outlineShown) toggleOutline();
    requestAssistFocus();
  };

  return (
    <Flex ref={rootRef} direction="column" h="100%" style={{ overflow: 'hidden' }}>
      {}
      <Box
        {...CAPTION_ROW}
        bg={handheld ? 'var(--page-bg)' : 'var(--mantine-color-default)'}
        style={{
          zIndex: 3,
          flexShrink: 0,
          transition: 'box-shadow 160ms ease, border-color 160ms ease',
          boxShadow: isPinned ? '0 8px 20px rgba(0, 0, 0, 0.18)' : 'none',
          borderBottom: isPinned ? '1px solid var(--mantine-color-default-border)' : '1px solid transparent',
          display: 'flex',
          flexDirection: splitBand ? 'column' : 'row',
        }}
      >
        {}
        {narrowWindow && (
          <Box
            {...(handheld ? { pl: HANDHELD_ROW.px, py: (HANDHELD_ROW.mih - ROUND_BUTTON.box) / 2 } : { py: PANEL_TOOLBAR_PY, pl: captionPad('left', 'left', 8) })}
            style={{ flexShrink: 0 }}
          >
            <SidebarDrawerButton />
          </Box>
        )}
        <Box flex={1} miw={0} style={handheld ? { alignSelf: 'center' } : undefined}>
        {}
        <Box
          maw={column}
          pl={handheld ? 0 : '20px'}
          pr={handheld ? captionPad('right', 'right', HANDHELD_ROW.px) : '20px'}
          py={handheld ? 0 : PANEL_TOOLBAR_PY}
          ml={handheld ? 'auto' : undefined}
          style={splitBand || handheld ? undefined : {
            marginLeft: `max(0px, min(calc((100% - ${aside} - ${columnPx}) / 2), calc(100% - ${columnPx} - ${CAPTION_RIGHT})))`,
            marginRight: `max(calc((100% - ${aside} - ${columnPx}) / 2 + ${aside}), ${CAPTION_RIGHT})`,
          }}
        >
          <Group ref={bandRef} justify="flex-end" align="center" wrap={splitBand ? 'wrap' : 'nowrap'} gap={splitBand || handheld ? 4 : compact ? 8 : 'md'}>
            {spot && <RunSpotButton spot={spot} compact={compact} t={t} />}
            {}
            {isDirty && !handheld ? (
              <Badge color="var(--mantine-color-warning)" variant="light" style={{ flexShrink: 0 }}>{t('flow.unsaved')}</Badge>
            ) : (
              !compact && <Text fz="xs" c="dimmed" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>{t('flow.saved')}</Text>
            )}
            {(isDirty || !handheld) && (
              <>
                <FlowBandButton compact={compact} label={t('flow.restore')} icon={<RotateCcw size={14} />} onClick={handleRestore} disabled={!isDirty} />
                <FlowBandButton compact={compact} label={t('flow.saveFlow')} icon={<Save size={14} />} onClick={() => { void handleSave(); }} disabled={!isDirty} />
              </>
            )}
            {isThisRunning ? (
              <FlowBandButton compact={compact} tone="danger" label={t('flow.stopFlow')} icon={<Square size={13} fill="currentColor" />} onClick={handleStop} />
            ) : (
              <FlowBandButton
                compact={compact}
                tone="primary"
                label={t('flow.runFlow')}
                icon={isExecuting ? <Loader size={14} color="white" /> : <Play size={14} />}
                onClick={() => { void handleRun(); }}
                disabled={isExecuting}
              />
            )}
            <Tooltip label={t('flow.assist.open')} position="bottom">
              <ActionIcon
                variant="subtle"
                size="md"
                aria-label={t('flow.assist.open')}
                aria-pressed={assistShown}
                onClick={toggleAssist}
                data-assist-toggle=""
              >
                <Sparkles size={14} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={outlineLabel} position="bottom">
              <ActionIcon
                variant="subtle"
                size="md"
                aria-label={outlineLabel}
                aria-pressed={outlineShown && !assistShown}
                onClick={() => {
                  if (assistShown) setAssistTab('steps');
                  else toggleOutline();
                }}
                data-outline-toggle=""
              >
                <TableOfContents size={14} />
              </ActionIcon>
            </Tooltip>
            <Menu position="bottom-end" withArrow shadow="md">
              <Menu.Target>
                <TooltipTarget label={t('common.moreActions')} position="bottom">
                  <ActionIcon variant="default" size="md" aria-label={t('common.moreActions')}>
                    <EllipsisVertical size={14} />
                  </ActionIcon>
                </TooltipTarget>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item leftSection={<Copy size={14} />} onClick={onDuplicate}>{t('flow.duplicateFlow')}</Menu.Item>
                <Menu.Item leftSection={<Upload size={14} />} onClick={onExport}>{t('flow.exportFlow')}</Menu.Item>
                <Menu.Item leftSection={<RotateCcwClock size={14} />} onClick={() => setVersionsOpen(true)}>{t('flow.versions.open')}</Menu.Item>
                <Menu.Item leftSection={<ArrowUp size={14} />} disabled={!canMoveUp} onClick={onMoveUp}>{t('flow.flow.moveUp')}</Menu.Item>
                <Menu.Item leftSection={<ArrowDown size={14} />} disabled={!canMoveDown} onClick={onMoveDown}>{t('flow.flow.moveDown')}</Menu.Item>
                <Menu.Divider />
                <DangerMenuItem leftSection={<Trash size={14} />} onClick={onDelete}>{t('flow.deleteFlow')}</DangerMenuItem>
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Box>
        </Box>
      </Box>
      <Flex flex={1} miw={0} mih={0} style={{ position: 'relative' }}>
      <Box
        flex={1}
        h="100%"
        miw={0}
        ref={viewportRef}
        style={{ overflowY: 'auto' }}
        onFocusCapture={(event) => noteEditorFocus(event.target as HTMLElement)}
      >
        <Box ref={sentinelRef} h="1px" aria-hidden style={{ visibility: 'hidden', pointerEvents: 'none' }} />
        <Box p="24px 20px 40px">
          <Box maw={column} mx="auto">
            <Stack gap="xl">

              <SectionCard id={FLOW_SECTION_IDS.name}>
                <Stack gap="xs">
                  {}
                  <RenameInput
                    key={flow.id}
                    label={t('flow.flowName')}
                    placeholder={t('flow.flowName.placeholder')}
                    value={flow.name}
                    onChange={(name) => updateFlow({ ...flow, name })}
                    ai={flowAiSource(flow)}
                    mode="field"
                    size="lg"
                  />
                  <AppTextarea
                    label={t('common.description')}
                    placeholder={t('flow.flowDescription.placeholder')}
                    value={flow.description}
                    onChange={(e) => updateFlow({ ...flow, description: e.currentTarget.value })}
                    minRows={2}
                    autosize
                    size="sm"
                  />
                </Stack>
              </SectionCard>

              <SectionCard id={FLOW_SECTION_IDS.trigger}>
                <Stack gap="sm">
                  <Text fw={600} fz="sm" c="var(--mantine-color-default-color)">{t('flow.trigger')}</Text>
                  <TriggerEditor flow={flow} t={t} />
                </Stack>
              </SectionCard>

              <Box id={FLOW_SECTION_IDS.settings}>
                <FlowVariablesPanel flow={flow} t={t} onChange={handleVariablesChange} />
              </Box>

              <FlowStepsCard flow={flow} t={t} onAddStep={handleAddStep} />

              {hasExecutionLogs && (
                <Box id={FLOW_SECTION_IDS.results}>
                  <ExecutionResultPanel
                    steps={flow.steps}
                    flowName={flow.name}
                    t={t}
                  />
                </Box>
              )}
            </Stack>
          </Box>
        </Box>
      </Box>
      <OutlinePane flow={flow} t={t} narrow={outlineNarrow} width={outlineWidth} widthLimits={widthLimits} />
      </Flex>
      <FlowVersionsDialog
        open={versionsOpen}
        onClose={() => setVersionsOpen(false)}
        flowId={flow.id}
        flowName={flow.name}
        dirty={isDirty}
        t={t}
      />
    </Flex>
  );
};
