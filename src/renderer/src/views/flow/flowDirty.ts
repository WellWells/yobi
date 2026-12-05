import type { FlowDefinition, SkillInstance } from '../../../../shared/types';

const stepJson = new WeakMap<SkillInstance, string>();

function jsonOfStep(step: SkillInstance): string {
  let json = stepJson.get(step);
  if (json === undefined) {
    json = JSON.stringify(step);
    stepJson.set(step, json);
  }
  return json;
}

export function flowDiffersFromSaved(flow: FlowDefinition, saved: FlowDefinition | undefined): boolean {
  if (!saved) return true;
  if (flow === saved) return false;
  const { steps, ...rest } = flow;
  const { steps: savedSteps, ...savedRest } = saved;
  const keys = (value: object): string => Object.entries(value).filter(([, v]) => v !== undefined).map(([k]) => k).join('\n');
  if (keys(flow) !== keys(saved)) return true;
  if (JSON.stringify(rest) !== JSON.stringify(savedRest)) return true;
  if (steps.length !== savedSteps.length) return true;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i] !== savedSteps[i] && jsonOfStep(steps[i]) !== jsonOfStep(savedSteps[i])) return true;
  }
  return false;
}
