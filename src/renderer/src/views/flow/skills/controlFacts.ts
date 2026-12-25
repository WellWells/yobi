import { useShallow } from 'zustand/react/shallow';
import { useFlowStore } from '../../../store/useFlowStore';
import { OUTPUT_KEY_RE } from '../../../../../shared/flowValidation';
import { loopVarName } from '../../../../../shared/flowBlockStructure';
import type { SkillInstance, SkillType } from '../../../../../shared/types';
import { describeRef, placeOf, scopeAt } from '../stepSummary';
import { innermostLoop } from '../stepSummary/structure';
import { RESERVED_NAMES } from '../stepSummary/control';
import { loopSubfields } from '../variableInsert';

type T = (key: string) => string;

const TEXT_OUTPUT_SKILLS: ReadonlySet<SkillType> = new Set<SkillType>([
  'llm', 'text', 'translate', 'browser', 'youtube', 'file_read', 'weather', 'forex', 'almanac', 'sysinfo', 'clipboard',
]);

const LIST_FIELDS: Partial<Record<SkillType, string>> = { x_thread: 'replies', research: 'sources', sysinfo: 'deviceBatteryList' };

const WHOLE_REF_RE = /^\{\{\s*([^{}]+?)\s*\}\}$/;

export type LoopVarProblem = 'format' | 'reserved' | 'outer' | 'output' | '';

export interface LoopFacts {
  varProblem: LoopVarProblem;
  varConflict: string;
  source: string;
  fields: string;
  exampleFields: string;
  plain: boolean;
  notList: boolean;
}

const NO_LOOP_FACTS: LoopFacts = { varProblem: '', varConflict: '', source: '', fields: '', exampleFields: '', plain: false, notList: false };

function loopVarProblem(steps: readonly SkillInstance[], index: number): Pick<LoopFacts, 'varProblem' | 'varConflict'> {
  const step = steps[index];
  const name = loopVarName(step);
  if (!OUTPUT_KEY_RE.test(name)) return { varProblem: 'format', varConflict: '' };
  if (RESERVED_NAMES.has(name)) return { varProblem: 'reserved', varConflict: '' };
  const outer = [...scopeAt(steps, index).loops].reverse().find((loop) => loop.name === name);
  if (outer) return { varProblem: 'outer', varConflict: `#${outer.index + 1}` };
  const output = steps.findIndex((other) => other.outputKey?.trim() === name && other.id !== step.id);
  if (output >= 0) return { varProblem: 'output', varConflict: `#${output + 1}` };
  return { varProblem: '', varConflict: '' };
}

export function loopFacts(steps: readonly SkillInstance[], index: number, t: T): LoopFacts {
  const step = steps[index];
  if (step?.type !== 'loop') return NO_LOOP_FACTS;
  const facts: LoopFacts = { ...NO_LOOP_FACTS, ...loopVarProblem(steps, index) };
  const ref = WHOLE_REF_RE.exec((step.config.input ?? '').trim())?.[1];
  if (!ref) return facts;
  const described = describeRef(ref, { t, steps, index });
  if (!described.resolved) return facts;
  facts.source = described.text;
  if (described.kind !== 'step' || described.stepIndex === undefined) return facts;
  const sourceType = steps[described.stepIndex].type;
  const subPath = ref.split('.').slice(1).join('.');
  if (subPath && LIST_FIELDS[sourceType] !== subPath) return facts;
  if (!subPath && TEXT_OUTPUT_SKILLS.has(sourceType)) return { ...facts, notList: true };
  if (!subPath && LIST_FIELDS[sourceType]) return facts;
  const fields = loopSubfields(sourceType);
  if (fields.length === 0) return { ...facts, plain: true };
  return { ...facts, fields: fields.join(t('flow.summary.sep')), exampleFields: fields.slice(0, 2).join(',') };
}

export function loopVarRefCount(steps: readonly SkillInstance[], index: number, name: string): number {
  return loopVarRefSteps(steps, index, name).reduce((sum, entry) => sum + entry.count, 0);
}

function refPattern(name: string): RegExp {
  return new RegExp(`\\{\\{\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\\s.}])`, 'g');
}

export function loopVarRefSteps(steps: readonly SkillInstance[], index: number, name: string): Array<{ index: number; count: number }> {
  const end = placeOf(steps, index).partner;
  if (!name || end === null || !OUTPUT_KEY_RE.test(name)) return [];
  const found: Array<{ index: number; count: number }> = [];
  for (let i = index + 1; i < end; i++) {
    const step = steps[i];
    if (step.type === 'loop' && loopVarName(step) === name) {
      const innerEnd = placeOf(steps, i).partner;
      if (innerEnd !== null) {
        i = innerEnd;
        continue;
      }
    }
    const count = Object.values(step.config).reduce((sum, value) => sum + (typeof value === 'string' ? (value.match(refPattern(name)) ?? []).length : 0), 0);
    if (count > 0) found.push({ index: i, count });
  }
  return found;
}

export interface IfFacts {
  from: number;
  to: number;
  count: number;
}

export function ifFacts(steps: readonly SkillInstance[], index: number): IfFacts {
  const end = steps[index]?.type === 'if' ? placeOf(steps, index).partner : null;
  if (end === null) return { from: 0, to: 0, count: -1 };
  const count = end - index - 1;
  return count > 0 ? { from: index + 2, to: end, count } : { from: 0, to: 0, count: 0 };
}

export interface OnChangeFacts {
  stopAt: number;
  stopInLoop: boolean;
  loopVar: string;
}

export function onChangeFacts(steps: readonly SkillInstance[], index: number): OnChangeFacts {
  const key = steps[index]?.outputKey?.trim();
  const loop = innermostLoop(steps, index);
  const loopVar = loop === null ? '' : loopVarName(steps[loop]);
  if (!key) return { stopAt: 0, stopInLoop: false, loopVar };
  let next = index + 1;
  while (steps[next]?.type === 'comment') next++;
  const stop = steps[next];
  if (stop?.type !== 'stop' || WHOLE_REF_RE.exec((stop.config.value ?? '').trim())?.[1]?.split('.')[0] !== key) {
    return { stopAt: 0, stopInLoop: false, loopVar };
  }
  return { stopAt: next + 1, stopInLoop: innermostLoop(steps, next) !== null, loopVar };
}

export function stopInLoop(steps: readonly SkillInstance[], index: number): boolean {
  return innermostLoop(steps, index) !== null;
}

export function useStepFacts<F extends object>(
  flowId: string | undefined,
  stepId: string,
  read: (steps: readonly SkillInstance[], index: number) => F,
  fallback: F,
): F {
  return useFlowStore(useShallow((state) => {
    const steps = flowId ? state.flows.find((flow) => flow.id === flowId)?.steps : undefined;
    const index = steps ? steps.findIndex((step) => step.id === stepId) : -1;
    return steps && index >= 0 ? read(steps, index) : fallback;
  }));
}

export function useSavedField(flowId: string | undefined, stepId: string, field: string): string | null {
  return useFlowStore((state) => {
    const saved = flowId ? state.savedFlows[flowId]?.steps.find((step) => step.id === stepId) : undefined;
    return saved ? saved.config[field] ?? '' : null;
  });
}
