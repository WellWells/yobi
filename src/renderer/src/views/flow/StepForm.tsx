import React, { useCallback, useRef } from 'react';
import { Box, Group, Text } from '@mantine/core';
import { AppButton } from '../../components/AppButton';
import { matchesShortcut } from '../../store/shortcutStore';
import { useFlowStore } from '../../store/useFlowStore';
import { isComposingKey } from '../../utils/imeKeys';
import { isWebClient } from '../../utils/webClient';
import { editorFieldOf, finishStepEditing, openStepField, useStepEditing } from './stepFieldEditor';
import { STEP_CONFIG_EDITOR } from './skills';
import { UnknownSettings } from './skills/UnknownSettings';
import { InsertDataMenu, InsertDataSubmenu, insertTokenAtCaret, type AvailableVarsInput } from './variableInsert';
import { useTextMenuExtra } from '../../components/textContextMenu/textMenuExtras';
import { takesInsertedText, type TextField } from '../../components/textContextMenu/textMenuTarget';
import type { OutputKeyError } from './skills/validation';
import { isNamed } from './stepSummary';
import type { NamedModel } from './flowCapabilities';
import { INSERT_DATA_IN_FORM, NO_INSERT_DATA } from './skills/types';
import { StepDraftButton, type StepDraftButtonRender } from './StepDraftButton';
import { STEP_FORM_CONTAINER } from './editorColumn';
import { stepHasOutput } from './stepOutput';
import { OutputKeyField } from './OutputKeyField';
import { hasLabelField } from './stepLabelRules';
import { RenameInput } from '../../components/RenameInput';
import { copyToClipboard } from '../../hooks/useCopyFeedback';
import { showAppNotice } from '../../hooks/useUiNotifications';
import { stepNameSource } from './assist/flowAssistActions';
import { fillTemplate } from '../../../../shared/fillTemplate';
import type { FlowVariable, SkillInstance, TriggerConfig } from '../../../../shared/types';

interface StepFormProps {
  step: SkillInstance;
  flowId: string;
  outputKeyError: OutputKeyError;
  varInput: () => AvailableVarsInput;
  flowTrigger?: TriggerConfig;
  flowVariables: FlowVariable[];
  namedModels: readonly NamedModel[];
  t: (k: string) => string;
}

const NO_MENU_ROOT: React.RefObject<HTMLElement | null> = { current: null };

export const StepForm: React.FC<StepFormProps> = ({ step, flowId, outputKeyError, varInput, flowTrigger, flowVariables, namedModels, t }) => {
  const updateStep = useFlowStore((s) => s.updateStep);
  const nameSource = useCallback(() => stepNameSource(flowId, step.id, namedModels), [flowId, step.id, namedModels]);
  const ConfigEditor = STEP_CONFIG_EDITOR[step.type];
  const skillLabelKey = `flow.skill.${step.type}` as const;

  const lastFieldRef = useRef<TextField | null>(null);
  const configRef = useRef<HTMLDivElement | null>(null);

  useTextMenuExtra(NO_INSERT_DATA.has(step.type) ? NO_MENU_ROOT : configRef, (insert) => (
    <InsertDataSubmenu varInput={varInput} insert={insert} t={t} />
  ));

  const handleConfigChange = useCallback((config: Record<string, string>) => {
    updateStep(flowId, step.id, { config });
  }, [flowId, step.id, updateStep]);

  const handleFocusCapture = useCallback((e: React.FocusEvent<HTMLElement>) => {
    if (e.currentTarget.contains(e.target) && takesInsertedText(e.target)) lastFieldRef.current = e.target;
  }, []);

  const handleInsertVar = useCallback((token: string): boolean => {
    const el = lastFieldRef.current;
    if (el?.checkVisibility() && takesInsertedText(el)) {
      insertTokenAtCaret(el, token);
      return true;
    }
    void copyToClipboard(token).then((copied) => {
      if (copied) showAppNotice({ level: 'info', message: fillTemplate(t('flow.insertData.copied'), { token }) });
    });
    return false;
  }, [t]);

  const editing = useStepEditing(flowId, step.id);
  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>): void => {
    if (isWebClient() || isComposingKey(e.nativeEvent) || !matchesShortcut(e, 'flow.externalEditor')) return;
    const field = e.currentTarget.contains(e.target as Node) ? editorFieldOf(e.target) : null;
    if (!field) return;
    e.preventDefault();
    if (!e.repeat) void openStepField({ flowId, stepId: step.id, field }, step.label.trim() || t(skillLabelKey));
  };

  const showLabel = hasLabelField(step.type);
  const insertInForm = INSERT_DATA_IN_FORM.has(step.type);
  const readsClipboard = step.type === 'clipboard' && step.config.action !== 'write';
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

  return (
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

      {editing && (
        <Group justify="space-between" gap="xs" wrap="nowrap">
          <Text fz="xs" c="var(--text-muted)">{t('chat.editor.editing')}</Text>
          <AppButton variant="default" size="compact-xs" onClick={() => void finishStepEditing(flowId, step.id)}>{t('chat.editor.done')}</AppButton>
        </Group>
      )}

      <Box ref={configRef} onFocusCapture={handleFocusCapture} onKeyDown={handleKeyDown} style={STEP_FORM_CONTAINER}>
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
      <UnknownSettings step={step} onChange={handleConfigChange} t={t} />
      {!insertInForm && !NO_INSERT_DATA.has(step.type) && !readsClipboard && insertDataMenu}

      {stepHasOutput(step) && <OutputKeyField step={step} flowId={flowId} error={outputKeyError} t={t} />}
    </>
  );
};
