import React from 'react';
import { PromptAuthorButton } from '../../components/PromptAuthorButton';
import type { PromptDraftApply } from '../../components/PromptAuthorDialog';
import type { PromptAuthorKind, PromptDraftContext, PromptDraftVariable } from '../../../../shared/promptAuthor';
import { useFlowStore } from '../../store/useFlowStore';
import { availableVarGroups, type AvailableVarsInput } from './variableInsert';

export type StepDraftKind = Extract<PromptAuthorKind, 'flowPrompt' | 'botMessage' | 'emailBody'>;

export type StepDraftButtonRender = (field: string, kind: StepDraftKind, fieldLabel: string) => React.ReactNode;

export function stepDraftVariables(input: AvailableVarsInput, t: (key: string) => string): PromptDraftVariable[] {
  const seen = new Map<string, PromptDraftVariable>();
  for (const group of availableVarGroups(input, t)) {
    for (const { token, hint } of group.tokens) {
      const name = token.replace(/^\{\{|\}\}$/g, '').trim();
      if (!name || seen.has(name)) continue;
      seen.set(name, hint ? { name, hint } : { name });
    }
  }
  return [...seen.values()];
}

export function applyStepDraft(flowId: string, stepId: string, field: string, draft: string, base: string): PromptDraftApply {
  const state = useFlowStore.getState();
  const step = state.flows.find((flow) => flow.id === flowId)?.steps.find((candidate) => candidate.id === stepId);
  if (!step || (step.config[field] ?? '') !== base) return 'changed';
  state.updateStep(flowId, stepId, { config: { ...step.config, [field]: draft } });
  return true;
}

interface Props {
  flowId: string;
  stepId: string;
  stepLabel: string;
  field: string;
  kind: StepDraftKind;
  fieldLabel: string;
  value: string;
  varInput: () => AvailableVarsInput;
  t: (key: string) => string;
}

export const StepDraftButton: React.FC<Props> = ({ flowId, stepId, stepLabel, field, kind, fieldLabel, value, varInput, t }) => {
  const context = (): PromptDraftContext => {
    const flow = useFlowStore.getState().flows.find((candidate) => candidate.id === flowId);
    return {
      flowName: (flow?.name ?? '').slice(0, 200),
      flowDescription: (flow?.description ?? '').slice(0, 2_000),
      stepLabel: stepLabel.slice(0, 200),
    };
  };
  return (
    <PromptAuthorButton
      kind={kind}
      currentPrompt={value}
      t={t}
      fieldLabel={fieldLabel}
      variables={() => stepDraftVariables(varInput(), t)}
      context={context}
      onApply={async (draft, base) => applyStepDraft(flowId, stepId, field, draft, base)}
    />
  );
};
