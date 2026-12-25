export interface AgentPlan {
  steps: string[];
  done: number[];
}

export const MAX_PLAN_STEPS = 4;
export const MAX_PLAN_STEPS_BYOK = 8;

export const MAX_SELF_ASSESSED_STEPS = 40;
export const MAX_SELF_ASSESSED_STEPS_BYOK = 60;
const MAX_PLAN_STEP_CHARS = 100;

export const MAX_DELEGATE_BATCH_BYOK = 5;

export function planStepCap(lean: boolean): number {
  return lean ? MAX_PLAN_STEPS_BYOK : MAX_PLAN_STEPS;
}

export function selfAssessedStepCap(lean: boolean): number {
  return lean ? MAX_SELF_ASSESSED_STEPS_BYOK : MAX_SELF_ASSESSED_STEPS;
}

export function emptyPlan(): AgentPlan {
  return { steps: [], done: [] };
}

export function readStepBudget(json: unknown, cap: number = MAX_SELF_ASSESSED_STEPS_BYOK): { stepsNeeded?: number } {
  if (typeof json !== 'object' || json === null) return {};
  const raw = (json as Record<string, unknown>).steps_needed
    ?? (json as Record<string, unknown>).stepsNeeded;
  const value = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isInteger(value) || value < 1) return {};
  return { stepsNeeded: Math.min(value, cap) };
}

export function readPlanFields(json: unknown, cap: number = MAX_PLAN_STEPS_BYOK): { plan?: string[]; planDone?: number[] } {
  if (typeof json !== 'object' || json === null) return {};
  const obj = json as Record<string, unknown>;

  const steps = Array.isArray(obj.plan)
    ? obj.plan
        .filter((step): step is string => typeof step === 'string' && step.trim().length > 0)
        .map((step) => step.trim().slice(0, MAX_PLAN_STEP_CHARS))
        .slice(0, cap)
    : [];

  const doneSource = Array.isArray(obj.plan_done) ? obj.plan_done
    : Array.isArray((obj as { planDone?: unknown }).planDone) ? (obj as { planDone: unknown[] }).planDone
    : [];
  const done = Array.from(new Set(
    doneSource
      .map((value) => (typeof value === 'number' ? value : Number.parseInt(String(value), 10)))
      .filter((value) => Number.isInteger(value) && value >= 1),
  )).sort((a, b) => a - b);

  return {
    ...(steps.length > 0 ? { plan: steps } : {}),
    ...(done.length > 0 ? { planDone: done } : {}),
  };
}

function planStepKey(step: string): string {
  return step.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function applyPlanUpdate(plan: AgentPlan, steps?: string[], done?: number[], cap: number = MAX_PLAN_STEPS): void {
  if (steps) {
    const seen = new Set(plan.steps.map(planStepKey));
    for (const step of steps) {
      if (plan.steps.length >= cap) break;
      const key = planStepKey(step);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      plan.steps.push(step);
    }
  }
  if (!done) return;
  for (const index of done) {
    if (index <= plan.steps.length && !plan.done.includes(index)) plan.done.push(index);
  }
  plan.done.sort((a, b) => a - b);
}

export function planComplete(plan: AgentPlan): boolean {
  return plan.steps.length > 0 && plan.done.length >= plan.steps.length;
}

export function renderPlan(plan: AgentPlan): string[] {
  if (plan.steps.length === 0) return [];
  return [
    'YOUR PLAN (you wrote this; keep "plan_done" up to date):',
    ...plan.steps.map((step, index) => `  [${plan.done.includes(index + 1) ? 'x' : ' '}] ${index + 1}. ${step}`),
  ];
}

export function planRequest(lean: boolean, stepCap = selfAssessedStepCap(lean)): string[] {
  return [
    `- On this FIRST action, ALSO include "plan": [1-${planStepCap(lean)} short sub-goals that together cover the GOAL;`,
    '  ONE for a one-thing GOAL, never "read the request" or "reply"] — your checklist for the run.',
    `- ALSO include "steps_needed": how many tool calls the whole GOAL will take (1-${stepCap}).`,
    lean
      ? '  Judge the real work now: a lookup is 2-3, a'
      : '  You get ONE estimate and it cannot be revised, so judge the real work: a lookup is 2-3, a',
    '  researched comparison 8-12, a long back-and-forth with files or commands 20+. Over-asking',
    '  costs nothing — you stop as soon as you can answer — but the run ENDS at the number you give.',
  ];
}

export function reestimateNotice(stepsLeft: number, taken: number, cap: number): string {
  return [
    `STEPS RUNNING OUT: you have ${stepsLeft} step(s) left and your plan still has unchecked items.`,
    `If the GOAL needs more, ALSO include "steps_needed" with your next action: the TOTAL tool calls the whole GOAL`,
    `takes, counting the ${taken} already used (at most ${cap}). This is your one re-estimate; if not, finish with what you have.`,
  ].join('\n');
}

export const PLAN_PROGRESS: readonly string[] = [
  '- ALSO include "plan_done": [1-based indices of the plan items now finished].',
  '  Existing items are fixed; to add work they missed, send "plan" with ONLY the new item.',
];

export const PLAN_DONE_NUDGE = [
  'Every item in your plan is checked off. Output the "finish" action now, unless an observation',
  'above revealed a gap the plan missed — in that case take the ONE step that closes it.',
].join('\n');
