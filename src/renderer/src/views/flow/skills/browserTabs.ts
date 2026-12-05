import { useMemo } from 'react';
import { useFlowStore } from '../../../store/useFlowStore';
import { scopeAt, stepDisplayName, stepSummary } from '../stepSummary';
import { wholeRef } from '../stepSummary/core';
import type { FlowDefinition, SkillInstance, SkillType } from '../../../../../shared/types';

export interface TabChainStep {
  stepId: string;
  number: number;
  name: string;
  type: SkillType;
  tab: string;
  url: string;
}

function chainStep(steps: readonly SkillInstance[], at: number, t: (key: string) => string): TabChainStep {
  const step = steps[at];
  return {
    stepId: step.id, number: at + 1, name: stepDisplayName(step, t), type: step.type,
    tab: step.outputKey, url: (step.config.url ?? '').trim(),
  };
}

export function tabOpenersBefore(steps: readonly SkillInstance[], index: number, t: (key: string) => string): TabChainStep[] {
  return [...scopeAt(steps, index).outputs.values()]
    .filter((at) => steps[at]?.type === 'browser_open')
    .sort((a, b) => a - b)
    .map((at) => chainStep(steps, at, t));
}

export function tabUsersOf(steps: readonly SkillInstance[], index: number, t: (key: string) => string): TabChainStep[] {
  const tab = steps[index]?.outputKey;
  if (!tab) return [];
  const users: TabChainStep[] = [];
  for (let i = index + 1; i < steps.length; i++) {
    const step = steps[i];
    if (step.type !== 'browser_js' && step.type !== 'browser_close') continue;
    const page = (step.config.page ?? '').trim();
    const names = wholeRef(page) === tab && scopeAt(steps, i).outputs.get(tab) === index;
    const closesAll = step.type === 'browser_close' && page.toLowerCase() === 'all';
    if (names || closesAll) users.push(chainStep(steps, i, t));
  }
  return users;
}

const NO_STEPS: readonly SkillInstance[] = [];

function editedFlow(state: { flows: FlowDefinition[]; selectedFlowId: string | null }): FlowDefinition | undefined {
  return state.flows.find((flow) => flow.id === state.selectedFlowId);
}

function useAroundStep<T>(stepId: string, derive: (flow: FlowDefinition | undefined, steps: readonly SkillInstance[], index: number) => T): T {
  const key = useFlowStore((state) => {
    const flow = editedFlow(state);
    const steps = flow?.steps ?? NO_STEPS;
    return JSON.stringify(derive(flow, steps, steps.findIndex((step) => step.id === stepId)));
  });
  return useMemo(() => JSON.parse(key) as T, [key]);
}

export interface TabPickerFacts {
  openers: TabChainStep[];
  issue: { text: string; tone: 'error' | 'warning' } | null;
}

export function useTabPickerFacts(stepId: string, t: (key: string) => string): TabPickerFacts {
  return useAroundStep(stepId, (flow, steps, index): TabPickerFacts => {
    if (index < 0) return { openers: [], issue: null };
    const summary = stepSummary(steps[index], {
      t, index, steps, variables: flow?.variables, triggers: flow ? [flow.trigger, ...(flow.extraTriggers ?? [])] : undefined,
    });
    const issue = summary.issue && (summary.state === 'error' || summary.state === 'warning')
      ? { text: summary.issue, tone: summary.state }
      : null;
    return { openers: tabOpenersBefore(steps, index, t), issue };
  });
}

export function useTabUsers(stepId: string, t: (key: string) => string): TabChainStep[] {
  return useAroundStep(stepId, (_flow, steps, index) => (index < 0 ? [] : tabUsersOf(steps, index, t)));
}
