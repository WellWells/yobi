import { isCodeSummary, llmProviderLabel, summarizeStep, type NamedModel } from './flowCapabilities';
import { isNamed } from './stepSummary/core';
import type { SkillInstance } from '../../../../shared/types';

export interface StepHeadline {
  title: string;
  detail: string;
  titleIsCode: boolean;
  detailIsCode: boolean;
}

export function stepHeadline(
  step: SkillInstance,
  t: (key: string) => string,
  models: readonly NamedModel[] = [],
): StepHeadline {
  const label = step.label.trim();
  const named = isNamed(step, t);
  const settings = summarizeStep(step.type, step.config);
  const provider = step.type === 'llm' ? llmProviderLabel(step.config.provider, models, t('flow.step.byokProvider')) : '';
  const summary = provider && settings ? `${provider} · ${settings}` : settings || provider;
  const code = isCodeSummary(step.type) && !provider;
  if (named) return { title: label, detail: summary, titleIsCode: false, detailIsCode: code };
  return { title: summary, detail: '', titleIsCode: code, detailIsCode: false };
}
