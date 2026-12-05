import React, { useCallback, useRef } from 'react';
import {
  ActionIcon, Badge, Box, Code, Group, Paper, Stack, Text, Tooltip, UnstyledButton,
} from '@mantine/core';
import { TriangleExclamationPoint, ArrowDown, ArrowUp, ChevronDown, ChevronsDownUp, ChevronsUpDown, Copy, CornerDownRight, Trash } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { ProgressMark, type ProgressState } from '../../components/ProgressMark';
import { MOVE_BLOCKED_MESSAGE, useFlowStore } from '../../store/useFlowStore';
import { SKILL_ICON, STEP_CONFIG_EDITOR, skillHue, isDangerSkill } from './skills';
import { InsertDataMenu, InsertDataSubmenu, insertTokenAtCaret, type AvailableVarsInput } from './variableInsert';
import { useTextMenuExtra } from '../../components/textContextMenu/textMenuExtras';
import type { OutputKeyError } from './skills/validation';
import { stepHeadline } from './stepHeadline';
import { isNamed } from './stepSummary';
import { useNamedModels } from './useNamedModels';
import { INSERT_DATA_IN_FORM, NO_INSERT_DATA } from './skills/types';
import { StepDraftButton, type StepDraftButtonRender } from './StepDraftButton';
import { deleteStepWithUndo } from './deleteStep';
import { InsertStepBelow } from './InsertStepBelow';
import { StepColorPicker } from './StepColorPicker';
import { readFlowStepColor } from '../../../../shared/flowStepColor';
import { stepColorBackground, stepColorTextVars } from '../../theme/flowStepColors';
import { noteScopeChange } from './moveNotice';
import { STEP_FORM_CONTAINER } from './editorColumn';
import { locateStep } from './outline/locateStep';
import { useFlowOutlineStore } from '../../store/useFlowOutlineStore';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { showAppNotice } from '../../hooks/useUiNotifications';
import { stepHasOutput } from './stepOutput';
import { OutputKeyField } from './OutputKeyField';
import { ATOMIC_STEPS, hasLabelField } from './stepLabelRules';
import { RenameInput } from '../../components/RenameInput';
import { stepNameSource } from './assist/flowAssistActions';
import type { FlowVariable, SkillInstance, SkillType, TriggerConfig } from '../../../../shared/types';

export { stepHasOutput };
export { ATOMIC_STEPS };

const END_MARKERS: SkillType[] = ['end_loop', 'end_if'];

export function stepDomId(stepId: string): string {
  return `flow-step-${stepId}`;
}

export interface StepCardProps {
  step: SkillInstance;
  index: number;
  total: number;
  flowId: string;
  outputKeyError: OutputKeyError;
  varInput: () => AvailableVarsInput;
  flowTrigger?: TriggerConfig;
  flowVariables?: FlowVariable[];
  dragHandle?: React.ReactNode;
  expanded: boolean;
  onToggle: (stepId: string) => void;
  runState?: ProgressState;
  issue?: string;
  issueTone?: 'error' | 'warning';
  blockFolded?: boolean;
  blockSize?: number;
  onToggleBlock?: (stepId: string) => void;
  path?: string;
  selected?: boolean;
  runError?: string;
  runNote?: string;
  ownerId?: string;
  ownerName?: string;
  guardText?: string;
  insertAt?: number;
  slim?: boolean;
  t: (k: string) => string;
}

const OWNED_STEPS: SkillType[] = ['end_loop', 'end_if', 'break', 'continue'];

const NO_VARIABLES: FlowVariable[] = [];

const NO_MENU_ROOT: React.RefObject<HTMLElement | null> = { current: null };

export const StepCard: React.FC<StepCardProps> = React.memo(({
  step, index, total, flowId, outputKeyError, varInput, flowTrigger,
  flowVariables = NO_VARIABLES, dragHandle, expanded, onToggle, runState, runError, runNote, selected, issue, issueTone,
  blockFolded, blockSize, onToggleBlock, path, ownerId, ownerName, guardText, insertAt, slim, t,
}) => {
  const { updateStep, moveStep, duplicateStep } = useFlowStore(
    useShallow((s) => ({
      updateStep: s.updateStep,
      moveStep: s.moveStep,
      duplicateStep: s.duplicateStep,
    })),
  );
  const namedModels = useNamedModels();
  const nameSource = useCallback(() => stepNameSource(flowId, step.id, namedModels), [flowId, step.id, namedModels]);
  const ConfigEditor = STEP_CONFIG_EDITOR[step.type];
  const skillLabelKey = `flow.skill.${step.type}` as const;

  const lastFocusedRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const configRef = useRef<HTMLDivElement | null>(null);

  useTextMenuExtra(NO_INSERT_DATA.has(step.type) ? NO_MENU_ROOT : configRef, (insert) => (
    <InsertDataSubmenu varInput={varInput} insert={insert} t={t} />
  ));

  const handleConfigChange = useCallback((config: Record<string, string>) => {
    updateStep(flowId, step.id, { config });
  }, [flowId, step.id, updateStep]);

  const handleFocusCapture = useCallback((e: React.FocusEvent) => {
    const el = e.target as HTMLElement;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      lastFocusedRef.current = el;
    }
  }, []);

  const handleInsertVar = useCallback((token: string) => {
    const el = lastFocusedRef.current;
    if (el && el.isConnected) {
      insertTokenAtCaret(el, token);
    } else {
      void navigator.clipboard?.writeText(token);
    }
  }, []);

  const handleDelete = useCallback(() => {
    deleteStepWithUndo(flowId, step.id, t);
  }, [flowId, step.id, t]);

  const handleMove = useCallback((direction: 'up' | 'down') => {
    const before = useFlowStore.getState().flows.find((flow) => flow.id === flowId)?.steps ?? [];
    const result = moveStep(flowId, step.id, direction);
    if (result.ok) {
      noteScopeChange(flowId, step.id, before, t);
      return;
    }
    if (result.reason === 'edge') return;
    showAppNotice({ level: 'warning', message: t(MOVE_BLOCKED_MESSAGE[result.reason]) });
  }, [flowId, step.id, moveStep, t]);

  if (!ConfigEditor) {
    return (
      <Paper withBorder p="sm" radius="md" bg="color-mix(in srgb, var(--mantine-color-error) 10%, transparent)">
        <Stack gap="xs">
          <Group justify="space-between" wrap="nowrap" align="flex-start">
            <Group gap="xs" wrap="nowrap" align="center">
              <Badge variant="light" color="var(--mantine-color-error)" size="sm" leftSection={<TriangleExclamationPoint size={14} />}>
                {t('flow.step.unknown')}
              </Badge>
              <Code fz="xs" c="var(--error-text)">{step.type}</Code>
              <Text fz="xs" c="dimmed">#{index + 1}</Text>
            </Group>
            <Tooltip label={t('flow.step.delete')} position="top">
              <ActionIcon variant="subtle" color="red" size="sm" aria-label={t('flow.step.delete')} onClick={handleDelete}>
                <Trash size={14} />
              </ActionIcon>
            </Tooltip>
          </Group>
          <Text fz="xs" c="dimmed">{t('flow.step.unknown.hint')}</Text>
        </Stack>
      </Paper>
    );
  }

  const hue = skillHue(step.type);
  const danger = isDangerSkill(step.type);
  const color = readFlowStepColor(step.color);
  const background = stepColorBackground(color)
    ?? (danger ? 'color-mix(in srgb, var(--mantine-color-error) 10%, var(--mantine-color-body))' : undefined);
  const atomic = ATOMIC_STEPS.includes(step.type);
  const showLabel = hasLabelField(step.type);
  const open = !atomic && (expanded || outputKeyError !== null);
  const headline = END_MARKERS.includes(step.type) && ownerName
    ? { title: fillTemplate(t('flow.summary.end'), { name: ownerName }), detail: '', titleIsCode: false, detailIsCode: false }
    : stepHeadline(step, t, namedModels);
  const insertInForm = INSERT_DATA_IN_FORM.has(step.type);
  const draftButton: StepDraftButtonRender = (field, kind, fieldLabel) => (
    <StepDraftButton
      flowId={flowId}
      stepId={step.id}
      stepLabel={step.label.trim() || t(skillLabelKey)}
      field={field}
      kind={kind}
      fieldLabel={fieldLabel}
      value={step.config[field] ?? ''}
      varInput={varInput}
      t={t}
    />
  );
  const insertDataMenu = <InsertDataMenu varInput={varInput} onInsert={handleInsertVar} t={t} />;

  const title = (
    <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
      {open && path && (
        <Text fz={11} c="var(--text-muted)" lineClamp={1} data-step-path="" style={{ wordBreak: 'break-all' }}>{path}</Text>
      )}
      {headline.title ? (
        <Text
          fz={slim ? 'xs' : 'sm'}
          fw={slim ? undefined : 500}
          c={slim ? 'var(--text-muted)' : undefined}
          mt={slim ? 2 : undefined}
          lineClamp={1}
          ff={headline.titleIsCode ? 'monospace' : undefined}
          style={{ wordBreak: 'break-all' }}
        >
          {headline.title}
        </Text>
      ) : (
        !atomic && <Text fz="sm" c="dimmed">{t('flow.step.notConfigured')}</Text>
      )}
      {!open && headline.detail && (
        <Text fz="xs" c="dimmed" lineClamp={1} ff={headline.detailIsCode ? 'monospace' : undefined} style={{ wordBreak: 'break-all' }}>
          {headline.detail}
        </Text>
      )}
      {guardText ? (
        <Text fz="xs" c="var(--text-muted)" data-step-guard="" style={{ display: 'flex', gap: 4, alignItems: 'flex-start' }}>
          <CornerDownRight size={12} style={{ flexShrink: 0, marginTop: 2 }} />
          {guardText}
        </Text>
      ) : blockFolded && blockSize ? (
        <Text fz="xs" c="var(--text-muted)" data-block-folded="">{fillTemplate(t('flow.step.block.foldedCount'), { count: String(blockSize) })}</Text>
      ) : null}
      {issue && !outputKeyError && (
        <Text
          fz="xs"
          c={issueTone === 'warning' ? 'var(--warning-text)' : 'var(--error-text)'}
          lineClamp={open ? undefined : 1}
          data-step-issue={issueTone ?? 'error'}
          style={{ display: 'flex', gap: 4, alignItems: 'flex-start', wordBreak: 'break-word' }}
        >
          <TriangleExclamationPoint size={12} style={{ flexShrink: 0, marginTop: 2 }} />
          {issue}
        </Text>
      )}
      {runNote && !runError && (
        <Text fz="xs" c="var(--text-muted)" lineClamp={1} data-step-run-note="">{runNote}</Text>
      )}
    </Stack>
  );

  const goToOwner = ownerId && OWNED_STEPS.includes(step.type)
    ? (): void => {
      useFlowOutlineStore.getState().select(flowId, ownerId);
      locateStep(ownerId, { focus: true });
    }
    : undefined;
  const ownerLabel = t(step.type === 'break' || step.type === 'continue' ? 'flow.step.goToLoop' : 'flow.outline.goToStart');

  return (
    <Paper
      withBorder={!slim || Boolean(color)}
      p="sm"
      py={slim ? 4 : undefined}
      radius="md"
      data-step-slim={slim ? '' : undefined}
      id={stepDomId(step.id)}
      data-step-id={step.id}
      data-step-color={color}
      data-selected={selected ? 'true' : undefined}
      style={{ ...stepColorTextVars(color), scrollMarginTop: 12, ...(selected ? { outline: '1px solid var(--mantine-primary-color-filled)', outlineOffset: 1 } : {}) }}
      data-expanded={open ? 'true' : 'false'}
      data-run={runState}
      bg={background ?? (slim ? 'transparent' : undefined)}
    >
      <Stack gap="xs">
        {}
        <Group
          justify="space-between"
          wrap="wrap"
          align="flex-start"
          gap="xs"
          data-step-header=""
          style={open ? { position: 'sticky', top: 0, zIndex: 3, background: background ?? 'var(--mantine-color-body)', paddingBlock: 4, marginBlock: -4 } : undefined}
        >
          <Group gap="xs" wrap="nowrap" align="flex-start" style={{ flex: '1 1 12rem', minWidth: 0 }}>
            {!slim && dragHandle}
            <Badge variant="light" color={hue} size="sm" leftSection={SKILL_ICON[step.type]} mt={1} style={{ flexShrink: 0 }}>
              {t(skillLabelKey)}
            </Badge>
            <Text fz="xs" c="dimmed" mt={2} style={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>#{index + 1}</Text>
            {runState && (
              <Box mt={5} style={{ display: 'inline-flex', flexShrink: 0 }}>
                <ProgressMark state={runState} />
              </Box>
            )}
            {atomic && goToOwner && (
              <Tooltip label={ownerLabel} position="top">
                <UnstyledButton
                  data-step-title=""
                  data-step-owner-link=""
                  onClick={goToOwner}
                  style={{ flex: 1, minWidth: 0, display: 'flex' }}
                >
                  {title}
                </UnstyledButton>
              </Tooltip>
            )}
            {atomic && !goToOwner && title}
            {!atomic && (
              <UnstyledButton
                aria-expanded={open}
                data-step-title=""
                disabled={outputKeyError !== null}
                onClick={() => onToggle(step.id)}
                style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'flex-start', gap: 4 }}
              >
                {title}
                <ChevronDown
                  size={14}
                  color="var(--mantine-color-dimmed)"
                  style={{ flexShrink: 0, marginTop: 3, transform: open ? 'rotate(180deg)' : undefined }}
                />
              </UnstyledButton>
            )}
          </Group>
          <Group gap={6} wrap="wrap" style={{ maxWidth: '100%' }}>
            {open && stepHasOutput(step) && (
              <Code fz="xs" c="dimmed">{`{{${step.outputKey}}}`}</Code>
            )}
            {onToggleBlock && (blockSize ?? 0) > 0 && (
              <Tooltip label={t(blockFolded ? 'flow.step.block.unfold' : 'flow.step.block.fold')} position="top">
                <ActionIcon
                  variant="subtle"
                  size="sm"
                  aria-label={t(blockFolded ? 'flow.step.block.unfold' : 'flow.step.block.fold')}
                  aria-pressed={blockFolded}
                  data-block-fold=""
                  onClick={() => onToggleBlock(step.id)}
                >
                  {blockFolded ? <ChevronsUpDown size={14} /> : <ChevronsDownUp size={14} />}
                </ActionIcon>
              </Tooltip>
            )}
            <StepColorPicker color={color} onChange={(next) => updateStep(flowId, step.id, { color: next })} t={t} />
            <InsertStepBelow flowId={flowId} at={insertAt ?? index + 1} t={t} />
            {!END_MARKERS.includes(step.type) && (
              <>
                <Tooltip label={t('flow.step.moveUp')} position="top">
                  <ActionIcon variant="subtle" size="sm" aria-label={t('flow.step.moveUp')} disabled={index === 0} onClick={() => handleMove('up')}>
                    <ArrowUp size={14} />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label={t('flow.step.moveDown')} position="top">
                  <ActionIcon variant="subtle" size="sm" aria-label={t('flow.step.moveDown')} disabled={index === total - 1} onClick={() => handleMove('down')}>
                    <ArrowDown size={14} />
                  </ActionIcon>
                </Tooltip>
              </>
            )}
            {!END_MARKERS.includes(step.type) && (
              <Tooltip label={t('flow.step.duplicate')} position="top">
                <ActionIcon variant="subtle" size="sm" aria-label={t('flow.step.duplicate')} onClick={() => duplicateStep(flowId, step.id)}>
                  <Copy size={14} />
                </ActionIcon>
              </Tooltip>
            )}
            <Tooltip label={t('flow.step.delete')} position="top">
              <ActionIcon variant="subtle" color="red" size="sm" aria-label={t('flow.step.delete')} onClick={handleDelete}>
                <Trash size={14} />
              </ActionIcon>
            </Tooltip>
          </Group>
        </Group>

        {runError && (
          <Text className="selectable" fz="xs" c="var(--error-text)" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {runError}
          </Text>
        )}

        {open && (
          <>
            {showLabel && (
              <RenameInput
                label={t('flow.step.label')}
                value={step.label}
                onChange={(label) => updateStep(flowId, step.id, { label })}
                ai={nameSource}
                mode="field"
                size="xs"
                data-find-skip={isNamed(step, t) ? undefined : ''}
              />
            )}

            <Box ref={configRef} onFocusCapture={handleFocusCapture} style={STEP_FORM_CONTAINER}>
              <ConfigEditor
                step={step}
                onChange={handleConfigChange}
                t={t}
                flowId={flowId}
                flowVariables={flowVariables}
                flowTrigger={flowTrigger}
                draftButton={draftButton}
                {...(insertInForm ? { insertData: insertDataMenu } : {})}
              />
            </Box>
            {!insertInForm && !NO_INSERT_DATA.has(step.type) && insertDataMenu}

            {stepHasOutput(step) && <OutputKeyField step={step} flowId={flowId} error={outputKeyError} t={t} />}
          </>
        )}
      </Stack>
    </Paper>
  );
});
