import { create } from 'zustand';
import { useI18nStore } from './i18nStore';
import type {
  FlowDefinition,
  FlowExecutionEvent,
  FlowExecutionLog,
  FlowExecutionResult,
  FlowBuildOutcome,
  FlowClarification,
  SkillInstance,
  SkillType,
  TriggerConfig,
} from '../../../shared/types';
import { flowApi } from '../api/electronApi';
import type { FlowSaveSource } from '../../../shared/flowVersions';
import { useFlowBuildStore } from './useFlowBuildStore';
import {
  cloneFlow, copyStepBlock, createDefaultFlow, createDefaultStep, createId, findLoopSource, findMatchingMarker, freeLoopVarName, mergeSaveReply,
  nextFreeOutputKey, stepInsertIndex, DEFAULT_OUTPUT_BASE,
} from './flowHelpers';
import { SKILLS_WITHOUT_OUTPUT_KEY } from '../../../shared/flowSkillSchema';
import { checkBlockStructure } from '../../../shared/flowBlockStructure';

export type RemovedSteps = ReadonlyArray<{ index: number; step: SkillInstance }>;

export type MoveStepResult = { ok: true } | { ok: false; reason: 'edge' | 'block' | 'outsideLoop' };

export const MOVE_BLOCKED_MESSAGE = {
  block: 'flow.editor.moveBlocked.block',
  outsideLoop: 'flow.editor.moveBlocked.outsideLoop',
} as const;

type RanFlow = Pick<FlowDefinition, 'name' | 'steps'>;

interface ActionState {
  flows: FlowDefinition[];
  savedFlows: Record<string, FlowDefinition>;
  selectedFlowId: string | null;
  newFlowOpen: boolean;
  newFlowAsked: number;
  executionLogs: FlowExecutionLog[];
  executionResult: FlowExecutionResult | null;
  isExecuting: boolean;
  runningFlowIds: string[];
  runs: Record<string, { id?: string; underWay: boolean }>;
  runSnapshots: Record<string, RanFlow | undefined>;

  loadFlows: () => Promise<void>;
  refreshFlows: () => Promise<void>;
  selectFlow: (flowId: string | null) => void;
  openNewFlow: () => void;
  createFlow: () => Promise<void>;
  updateFlow: (flow: FlowDefinition) => void;
  saveFlow: (flow: FlowDefinition, source?: FlowSaveSource, reviewed?: boolean) => Promise<void>;
  deleteFlow: (flowId: string) => Promise<void>;
  deleteFlows: (flowIds: string[]) => Promise<void>;
  setFlowsEnabled: (flowIds: string[], enabled: boolean) => Promise<void>;
  duplicateFlow: (flowId: string) => Promise<FlowDefinition | null>;
  reorderFlows: (orderedIds: string[]) => Promise<void>;
  adoptSavedOrder: (saved: FlowDefinition[]) => void;
  executeFlow: (flowId: string) => Promise<FlowExecutionResult | null>;
  abortFlow: (flowId: string) => Promise<void>;
  buildFlow: (
    description: string,
    buildId: string,
    answers?: FlowClarification[],
    providerUrl?: string,
  ) => Promise<FlowBuildOutcome>;
  adoptFlow: (flow: FlowDefinition) => void;
  replaceSavedFlow: (flow: FlowDefinition) => void;
  dropRemovedFlow: (flowId: string) => void;
  restoreFlow: (flowId: string) => void;
  addStep: (flowId: string, type?: SkillType, at?: number) => string | null;
  removeStep: (flowId: string, stepId: string) => RemovedSteps | null;
  restoreRemovedSteps: (flowId: string, removed: RemovedSteps) => void;
  duplicateStep: (flowId: string, stepId: string) => string | null;
  updateStep: (flowId: string, stepId: string, patch: Partial<SkillInstance>) => void;
  moveStep: (flowId: string, stepId: string, direction: 'up' | 'down') => MoveStepResult;
  reorderSteps: (flowId: string, activeId: string, overId: string) => void;
  updateTrigger: (flowId: string, trigger: TriggerConfig) => void;
  addExtraTrigger: (flowId: string) => void;
  updateExtraTrigger: (flowId: string, index: number, trigger: TriggerConfig) => void;
  removeExtraTrigger: (flowId: string, index: number) => void;
  appendExecutionLog: (log: FlowExecutionLog) => void;
  markFlowRunning: (flowId: string, runId?: string, told?: Pick<FlowExecutionEvent, 'name' | 'steps'>) => void;
  markFlowDone: (flowId: string, runId?: string, outcome?: FlowExecutionEvent['outcome']) => void;
  importFlows: (flows: FlowDefinition[]) => Promise<void>;
}

const lastSave = new Map<string, Promise<unknown>>();
let saveRequestSeq = 0;
let savesUnderWay = 0;
let refreshSeq = 0;
let refreshMissed = false;

const LOG_LINES = 500;

function withinLimit(logs: FlowExecutionLog[]): FlowExecutionLog[] {
  if (logs.length <= LOG_LINES) return logs;
  const old = logs.findIndex((log, at) => logs.some((later, i) => i > at && later.stepId === log.stepId && (!log.error || later.error)));
  return old < 0 ? logs : logs.filter((_, at) => at !== old);
}

function overSaved(state: Pick<ActionState, 'flows' | 'savedFlows' | 'selectedFlowId'>, saved: FlowDefinition[]): Partial<ActionState> {
  const open = new Map(state.flows.map((flow) => [flow.id, flow]));
  const sameAsSaved = (flow: FlowDefinition | undefined, id: string): boolean => (
    flow !== undefined && JSON.stringify(flow) === JSON.stringify(state.savedFlows[id])
  );
  const flows = saved.map((flow) => {
    const here = open.get(flow.id);
    const before = state.savedFlows[flow.id];
    if (!here) return cloneFlow(flow);
    if (!before || sameAsSaved(flow, flow.id)) return here;
    return mergeSaveReply(here, before, flow);
  });
  const there = new Set(saved.map((flow) => flow.id));
  const kept = state.flows.filter((flow) => !there.has(flow.id)
    && (!state.savedFlows[flow.id] || (state.selectedFlowId === flow.id && !sameAsSaved(flow, flow.id))));
  const all = [...flows, ...kept];
  const savedFlows = Object.fromEntries(saved.map((flow) => [flow.id, sameAsSaved(flow, flow.id) ? state.savedFlows[flow.id] : cloneFlow(flow)]));
  const unchanged = all.length === state.flows.length && all.every((flow, index) => flow === state.flows[index])
    && Object.keys(state.savedFlows).length === saved.length && saved.every(({ id }) => savedFlows[id] === state.savedFlows[id]);
  if (unchanged) return {};
  return {
    flows: all,
    savedFlows,
    selectedFlowId: all.some((flow) => flow.id === state.selectedFlowId) ? state.selectedFlowId : null,
  };
}

function resultFromOutcome(
  { flows, runSnapshots, executionLogs }: Pick<ActionState, 'flows' | 'runSnapshots' | 'executionLogs'>,
  flowId: string,
  runId: string | undefined,
  outcome: NonNullable<FlowExecutionEvent['outcome']>,
): FlowExecutionResult {
  return {
    flowId,
    runId,
    success: outcome === 'succeeded',
    ...(outcome === 'stopped' ? { aborted: true } : {}),
    outputs: {},
    completedSteps: new Set(executionLogs.filter((log) => log.status === 'completed').map((log) => log.stepId)).size,
    totalSteps: (runSnapshots[flowId] ?? flows.find((flow) => flow.id === flowId))?.steps.length ?? 0,
    completedAt: new Date().toISOString(),
  };
}

export const useFlowStore = create<ActionState>((set, get) => ({
  flows: [],
  savedFlows: {},
  selectedFlowId: null,
  newFlowOpen: false,
  newFlowAsked: 0,
  executionLogs: [],
  executionResult: null,
  isExecuting: false,
  runningFlowIds: [],
  runs: {},
  runSnapshots: {},

  loadFlows: async () => {
    const flows = await flowApi.getAll();
    const savedFlows = Object.fromEntries(flows.map((flow) => [flow.id, cloneFlow(flow)]));
    set({ flows, savedFlows });
  },

  refreshFlows: async () => {
    const mine = ++refreshSeq;
    const savesBefore = saveRequestSeq;
    const saved = await flowApi.getAll();
    if (mine !== refreshSeq) return;
    if (savesBefore !== saveRequestSeq || savesUnderWay > 0) {
      refreshMissed = true;
      if (savesUnderWay === 0) await get().refreshFlows();
      return;
    }
    refreshMissed = false;
    const next = overSaved(get(), saved);
    if (next.flows) set(next);
  },

  selectFlow: (flowId) => {
    set({ selectedFlowId: flowId, newFlowOpen: false, executionLogs: [], executionResult: null });
  },

  openNewFlow: () => {
    set((state) => ({ selectedFlowId: null, newFlowOpen: true, newFlowAsked: state.newFlowAsked + 1, executionLogs: [], executionResult: null }));
  },

  createFlow: async () => {
    const t = useI18nStore.getState().t;
    const flow = createDefaultFlow(t);
    set((state) => ({
      flows: [...state.flows, flow],
      selectedFlowId: flow.id,
      newFlowOpen: false,
      executionLogs: [],
      executionResult: null,
    }));
    await get().saveFlow(flow);
  },

  updateFlow: (flow) => {
    set((state) => ({
      flows: state.flows.map((f) => (f.id === flow.id ? flow : f)),
    }));
  },

  saveFlow: async (flow, source, reviewed) => {
    const { id } = flow;
    const adopt = (saved: FlowDefinition, from: FlowDefinition | undefined): void => set((state) => ({
      flows: from ? state.flows.map((f) => (f.id === id ? mergeSaveReply(f, from, saved) : f)) : state.flows,
      savedFlows: { ...state.savedFlows, [id]: cloneFlow(saved) },
    }));
    const save = async (now: FlowDefinition): Promise<void> => {
      saveRequestSeq += 1;
      let sent = cloneFlow(now);
      let seen = reviewed;
      for (;;) {
        const base = get().savedFlows[id];
        const reply = await (seen ? flowApi.save(sent, source ?? 'user', true) : source ? flowApi.save(sent, source) : flowApi.save(sent));
        if (!reply) return;
        if (!('savedSince' in reply)) return adopt(reply, sent);
        const theirs = reply.savedSince;
        seen = false;
        adopt(theirs, base);
        sent = cloneFlow(base ? mergeSaveReply(sent, base, theirs) : { ...sent, updatedAt: theirs.updatedAt });
      }
    };
    const before = lastSave.get(id);
    savesUnderWay += 1;
    const mine = before
      ? before.catch(() => undefined).then(() => {
        const now = get().flows.find((f) => f.id === id);
        return now && save(now);
      })
      : save(flow);
    lastSave.set(id, mine);
    try {
      await mine;
    } finally {
      savesUnderWay -= 1;
      if (lastSave.get(id) === mine) lastSave.delete(id);
      if (savesUnderWay === 0 && refreshMissed) void get().refreshFlows().catch(() => undefined);
    }
  },

  deleteFlow: async (flowId) => {
    await flowApi.deleteFlow(flowId);
    set((state) => ({
      flows: state.flows.filter((f) => f.id !== flowId),
      selectedFlowId: state.selectedFlowId === flowId ? null : state.selectedFlowId,
      savedFlows: Object.fromEntries(Object.entries(state.savedFlows).filter(([id]) => id !== flowId)),
    }));
  },

  deleteFlows: async (flowIds) => {
    if (flowIds.length === 0) return;
    const idSet = new Set(flowIds);
    await flowApi.deleteFlows(flowIds);
    set((state) => ({
      flows: state.flows.filter((f) => !idSet.has(f.id)),
      selectedFlowId: state.selectedFlowId && idSet.has(state.selectedFlowId) ? null : state.selectedFlowId,
      savedFlows: Object.fromEntries(Object.entries(state.savedFlows).filter(([id]) => !idSet.has(id))),
    }));
  },

  setFlowsEnabled: async (flowIds, enabled) => {
    if (flowIds.length === 0) return;
    const idSet = new Set(flowIds);
    set((state) => ({
      flows: state.flows.map((f) => (idSet.has(f.id) ? { ...f, enabled } : f)),
      savedFlows: Object.fromEntries(
        Object.entries(state.savedFlows).map(([id, f]) => (idSet.has(id) ? [id, { ...f, enabled }] : [id, f])),
      ),
    }));
    const persisted = await flowApi.setFlowsEnabled(flowIds, enabled);
    if (!persisted || persisted.length === 0) return;
    const enabledById = new Map(persisted.map((f) => [f.id, f.enabled]));
    const adopt = (flow: FlowDefinition): FlowDefinition => {
      const next = enabledById.get(flow.id);
      return next === undefined || next === flow.enabled ? flow : { ...flow, enabled: next };
    };
    set((state) => ({
      flows: state.flows.map(adopt),
      savedFlows: Object.fromEntries(
        Object.entries(state.savedFlows).map(([id, f]) => [id, adopt(f)]),
      ),
    }));
  },

  duplicateFlow: async (flowId) => {
    const duplicated = await flowApi.duplicateFlow(flowId);
    if (!duplicated) return null;
    set((state) => {
      const nextFlows = state.flows.filter((f) => f.id !== duplicated.id);
      const sourceIndex = nextFlows.findIndex((f) => f.id === flowId);
      const insertAt = sourceIndex >= 0 ? sourceIndex + 1 : nextFlows.length;
      nextFlows.splice(insertAt, 0, duplicated);
      return {
        flows: nextFlows,
        selectedFlowId: duplicated.id,
        newFlowOpen: false,
        savedFlows: {
          ...state.savedFlows,
          [duplicated.id]: cloneFlow(duplicated),
        },
        executionLogs: [],
        executionResult: null,
      };
    });
    return duplicated;
  },

  reorderFlows: async (orderedIds) => {
    set((state) => {
      const byId = new Map(state.flows.map((f) => [f.id, f]));
      const next = orderedIds
        .map((id) => byId.get(id))
        .filter((f): f is FlowDefinition => Boolean(f));
      for (const f of state.flows) {
        if (!orderedIds.includes(f.id)) next.push(f);
      }
      return { flows: next };
    });
    const reordered = await flowApi.reorderFlows(orderedIds);
    if (Array.isArray(reordered)) get().adoptSavedOrder(reordered);
  },

  adoptSavedOrder: (saved) => {
    const places = new Map(saved.map(({ id }, index) => [id, index]));
    const placeOf = ({ id }: FlowDefinition): number => places.get(id) ?? places.size;
    set((state) => ({ flows: [...state.flows].sort((a, b) => placeOf(a) - placeOf(b)) }));
  },

  executeFlow: async (flowId) => {
    set((state) => ({
      isExecuting: true,
      runningFlowIds: [...state.runningFlowIds.filter((id) => id !== flowId), flowId],
      ...(state.selectedFlowId === flowId && !state.runs[flowId]?.underWay ? { executionLogs: [], executionResult: null } : {}),
    }));
    try {
      const result = await flowApi.execute(flowId);
      set((state) => {
        const last = state.runs[flowId];
        const ofLastRun = result.runId ? result.runId === last?.id : !last?.underWay;
        return state.selectedFlowId === flowId && ofLastRun ? { executionResult: result } : state;
      });
      return result;
    } finally {
      set((state) => ({
        isExecuting: false,
        runningFlowIds: state.runs[flowId]?.underWay ? state.runningFlowIds : state.runningFlowIds.filter((id) => id !== flowId),
      }));
    }
  },

  abortFlow: async (flowId) => {
    await flowApi.abort(flowId);
  },

  buildFlow: async (description, buildId, answers, providerUrl) => {
    useFlowBuildStore.getState().startBuild(buildId);
    const result = await flowApi.build({
      description,
      buildId,
      ...(answers?.length ? { answers: [...answers] } : {}),
      ...(providerUrl ? { providerUrl } : {}),
    });
    if (result.status === 'created') {
      const { flow } = result;
      set((state) => ({
        flows: [...state.flows.filter((existing) => existing.id !== flow.id), flow],
        savedFlows: { ...state.savedFlows, [flow.id]: cloneFlow(flow) },
      }));
    }
    return result;
  },

  adoptFlow: (flow) => {
    set((state) => (state.flows.some((existing) => existing.id === flow.id)
      ? state
      : {
          ...state,
          flows: [...state.flows, flow],
          savedFlows: { ...state.savedFlows, [flow.id]: cloneFlow(flow) },
        }));
  },

  replaceSavedFlow: (flow) => {
    set((state) => (state.flows.some((existing) => existing.id === flow.id)
      ? {
          flows: state.flows.map((existing) => (existing.id === flow.id ? cloneFlow(flow) : existing)),
          savedFlows: { ...state.savedFlows, [flow.id]: cloneFlow(flow) },
        }
      : state));
  },

  dropRemovedFlow: (flowId) => {
    set((state) => {
      const open = state.flows.find((f) => f.id === flowId);
      const saved = state.savedFlows[flowId];
      const keepEdits = open !== undefined && state.selectedFlowId === flowId
        && saved !== undefined && JSON.stringify(open) !== JSON.stringify(saved);
      const savedFlows = Object.fromEntries(Object.entries(state.savedFlows).filter(([id]) => id !== flowId));
      if (keepEdits) return { savedFlows };
      return {
        flows: state.flows.filter((f) => f.id !== flowId),
        selectedFlowId: state.selectedFlowId === flowId ? null : state.selectedFlowId,
        savedFlows,
      };
    });
  },

  restoreFlow: (flowId) => {
    const saved = get().savedFlows[flowId];
    if (!saved) return;
    set((state) => ({
      flows: state.flows.map((f) => (f.id === flowId ? cloneFlow(saved) : f)),
    }));
  },

  addStep: (flowId, type = 'shell', at) => {
    const t = useI18nStore.getState().t;
    const flow = get().flows.find(f => f.id === flowId);
    if (!flow) return null;
    const insertAt = at === undefined ? stepInsertIndex(flow.steps) : Math.max(0, Math.min(at, flow.steps.length));
    const existing = flow.steps;
    const sameTypeCount = existing.filter(s => s.type === type).length;
    const base = DEFAULT_OUTPUT_BASE[type] ?? type;
    const autoKey = SKILLS_WITHOUT_OUTPUT_KEY.includes(type) ? undefined : nextFreeOutputKey(base, existing, sameTypeCount + 1);
    const step = createDefaultStep(type, autoKey, t);
    if (type === 'loop') {
      const source = findLoopSource(existing, insertAt);
      if (source) step.config.input = `{{${source.outputKey.trim()}}}`;
      step.config.loopVar = freeLoopVarName(existing, insertAt);
    }
    const newSteps: SkillInstance[] = [step];
    if (type === 'loop') newSteps.push(createDefaultStep('end_loop', undefined, t));
    else if (type === 'if') newSteps.push(createDefaultStep('end_if', undefined, t));
    set((state) => ({
      flows: state.flows.map((f) => {
        if (f.id !== flowId) return f;
        const steps = [...f.steps];
        steps.splice(insertAt, 0, ...newSteps);
        return { ...f, steps };
      }),
    }));
    return step.id;
  },

  removeStep: (flowId, stepId) => {
    const flow = get().flows.find((f) => f.id === flowId);
    const idx = flow ? flow.steps.findIndex((s) => s.id === stepId) : -1;
    if (!flow || idx === -1) return null;
    const matchIdx = findMatchingMarker(flow.steps, idx);
    const at = (matchIdx === -1 ? [idx] : [idx, matchIdx]).sort((a, b) => a - b);
    const removed: RemovedSteps = at.map((index) => ({ index, step: flow.steps[index] }));
    const removeIds = new Set(removed.map((entry) => entry.step.id));
    set((state) => ({
      flows: state.flows.map((f) => (f.id === flowId ? { ...f, steps: f.steps.filter((s) => !removeIds.has(s.id)) } : f)),
    }));
    return removed;
  },

  restoreRemovedSteps: (flowId, removed) => {
    set((state) => ({
      flows: state.flows.map((f) => {
        if (f.id !== flowId) return f;
        const steps = [...f.steps];
        for (const { index, step } of removed) {
          if (steps.some((s) => s.id === step.id)) continue;
          steps.splice(Math.min(index, steps.length), 0, step);
        }
        return { ...f, steps };
      }),
    }));
  },

  duplicateStep: (flowId, stepId) => {
    const flow = get().flows.find((f) => f.id === flowId);
    const idx = flow ? flow.steps.findIndex((s) => s.id === stepId) : -1;
    const copied = flow && idx >= 0 ? copyStepBlock(flow.steps, idx) : null;
    if (!copied) return null;
    set((state) => ({
      flows: state.flows.map((f) => {
        if (f.id !== flowId) return f;
        const steps = [...f.steps];
        steps.splice(copied.insertAt, 0, ...copied.copies);
        return { ...f, steps };
      }),
    }));
    return copied.copies[0].id;
  },

  updateStep: (flowId, stepId, patch) => {
    set((state) => ({
      flows: state.flows.map((f) =>
        f.id === flowId
          ? {
              ...f,
              steps: f.steps.map((s) =>
                s.id === stepId ? { ...s, ...patch } : s,
              ),
            }
          : f,
      ),
    }));
  },

  moveStep: (flowId, stepId, direction) => {
    const flow = get().flows.find((f) => f.id === flowId);
    const idx = flow ? flow.steps.findIndex((s) => s.id === stepId) : -1;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (!flow || idx < 0 || targetIdx < 0 || targetIdx >= flow.steps.length) return { ok: false, reason: 'edge' };
    const steps = [...flow.steps];
    [steps[idx], steps[targetIdx]] = [steps[targetIdx], steps[idx]];
    const issue = checkBlockStructure(flow.steps) ? null : checkBlockStructure(steps);
    if (issue) return { ok: false, reason: issue.kind === 'outsideLoop' ? 'outsideLoop' : 'block' };
    set((state) => ({
      flows: state.flows.map((f) => (f.id === flowId ? { ...f, steps } : f)),
    }));
    return { ok: true };
  },

  reorderSteps: (flowId, activeId, overId) => {
    if (activeId === overId) return;
    set((state) => ({
      flows: state.flows.map((f) => {
        if (f.id !== flowId) return f;
        const steps = f.steps;
        const from = steps.findIndex((s) => s.id === activeId);
        const to = steps.findIndex((s) => s.id === overId);
        if (from < 0 || to < 0) return f;
        const active = steps[from];
        let spanStart = from;
        let spanEnd = from;
        if (active.type === 'loop' || active.type === 'if') {
          const match = findMatchingMarker(steps, from);
          if (match >= 0) { spanStart = Math.min(from, match); spanEnd = Math.max(from, match); }
        }
        if (to >= spanStart && to <= spanEnd) return f;
        const block = steps.slice(spanStart, spanEnd + 1);
        const rest = [...steps.slice(0, spanStart), ...steps.slice(spanEnd + 1)];
        const overIdx = rest.findIndex((s) => s.id === overId);
        if (overIdx < 0) return f;
        const insertAt = from < to ? overIdx + 1 : overIdx;
        rest.splice(insertAt, 0, ...block);
        return { ...f, steps: rest };
      }),
    }));
  },

  updateTrigger: (flowId, trigger) => {
    set((state) => ({
      flows: state.flows.map((f) =>
        f.id === flowId ? { ...f, trigger } : f,
      ),
    }));
  },

  addExtraTrigger: (flowId) => {
    set((state) => ({
      flows: state.flows.map((f) =>
        f.id === flowId
          ? { ...f, extraTriggers: [...(f.extraTriggers ?? []), { type: 'cron' } as TriggerConfig] }
          : f,
      ),
    }));
  },

  updateExtraTrigger: (flowId, index, trigger) => {
    set((state) => ({
      flows: state.flows.map((f) => {
        if (f.id !== flowId) return f;
        const extra = [...(f.extraTriggers ?? [])];
        if (index < 0 || index >= extra.length) return f;
        extra[index] = trigger;
        return { ...f, extraTriggers: extra };
      }),
    }));
  },

  removeExtraTrigger: (flowId, index) => {
    set((state) => ({
      flows: state.flows.map((f) => {
        if (f.id !== flowId) return f;
        const extra = (f.extraTriggers ?? []).filter((_, i) => i !== index);
        return { ...f, extraTriggers: extra.length ? extra : undefined };
      }),
    }));
  },

  appendExecutionLog: (log) => {
    set((state) => {
      if (log.flowId !== state.selectedFlowId) return state;
      const last = state.executionLogs.at(-1);
      const replaces = log.progress && last?.status === 'running' && last.stepId === log.stepId;
      return { executionLogs: withinLimit([...(replaces ? state.executionLogs.slice(0, -1) : state.executionLogs), log]) };
    });
  },

  markFlowRunning: (flowId, runId, told) => {
    set((state) => ({
      ...(state.selectedFlowId === flowId ? { executionLogs: [], executionResult: null } : {}),
      runs: { ...state.runs, [flowId]: { id: runId, underWay: true } },
      runningFlowIds: state.runningFlowIds.includes(flowId)
        ? state.runningFlowIds
        : [...state.runningFlowIds, flowId],
      runSnapshots: { ...state.runSnapshots, [flowId]: told?.steps ? { name: told.name, steps: told.steps } : state.savedFlows[flowId] },
    }));
  },

  markFlowDone: (flowId, runId, outcome) => {
    set((state) => ({
      runs: { ...state.runs, [flowId]: { id: runId, underWay: false } },
      runningFlowIds: state.runningFlowIds.filter((id) => id !== flowId),
      ...(outcome && state.selectedFlowId === flowId && !(runId && state.executionResult?.runId === runId)
        ? { executionResult: resultFromOutcome(state, flowId, runId, outcome) }
        : {}),
    }));
  },

  importFlows: async (incoming) => {
    const existingNames = new Set(get().flows.map((f) => f.name));
    const preparedFlows: FlowDefinition[] = [];

    for (const raw of incoming) {
      const id = createId();
      let name = raw.name ?? 'Imported Flow';
      if (existingNames.has(name)) {
        name = `${name} Copy`;
      }
      existingNames.add(name);
      preparedFlows.push({
        ...raw,
        id,
        name,
        steps: (raw.steps ?? []).map((s) => ({ ...s, id: createId(), config: { ...s.config } })),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }

    const lastFlow = preparedFlows[preparedFlows.length - 1];
    set((state) => ({
      flows: [...state.flows, ...preparedFlows],
      selectedFlowId: lastFlow?.id ?? state.selectedFlowId,
      newFlowOpen: lastFlow ? false : state.newFlowOpen,
      executionLogs: [],
      executionResult: null,
    }));

    await Promise.all(preparedFlows.map((flow) => get().saveFlow(flow, 'import')));
  },
}));
