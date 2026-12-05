import { create } from 'zustand';
import type { AgentCommandResult, AgentHelperStep, AgentRunSummary, AgentStageLabel, AgentTracePayload } from '../../../shared/types';
import type { ResearchProgress } from '../../../shared/researchProgress';
import { conversationMoveKey } from '../../../shared/conversationMove';
import { readsAnyPage } from '../../../shared/builtinConnectors';

export interface AgentTraceTurn {
  turn: number;
  tool?: string;
  config?: Record<string, string>;
  status: 'thinking' | 'running' | 'ok' | 'error';
  preview?: string;
  thought?: string;
  doing?: string;
  helperSteps?: AgentHelperStep[];
  provider?: string;
  stage?: { label: AgentStageLabel; detail?: string };
  research?: ResearchProgress;
  researchOwner?: { helperStep: number; settled: boolean };
}

export interface AgentPlanState {
  steps: string[];
  done: number[];
}

export interface AgentRunEnding {
  steps: AgentTraceTurn[];
  plan?: AgentPlanState;
  synthesizing: boolean;
  stage?: AgentStageLabel;
}

export interface AgentRunView {
  startedAt: number;
  title?: string;
  open?: boolean;
  ending?: AgentRunEnding;
}

export function runHeldOpen(runId: string | undefined): boolean {
  return Boolean(runId && useAgentRunStore.getState().runViews[runId]?.open);
}

const MAX_RUN_VIEWS = 32;

function withRunView(views: Record<string, AgentRunView>, runId: string, view: AgentRunView): Record<string, AgentRunView> {
  const next = { ...views };
  delete next[runId];
  next[runId] = view;
  for (const oldest of Object.keys(next).slice(0, -MAX_RUN_VIEWS)) delete next[oldest];
  return next;
}

export interface AgentPendingQuestion {
  runId: string;
  conversationPath: string;
  question: string;
  mcpServerIds?: readonly string[];
}

function connectorsThatStay(ids: readonly string[] | undefined): Set<string> {
  return new Set((ids ?? []).filter((id) => !readsAnyPage(id)));
}

export function sameConnectorScope(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  const left = connectorsThatStay(a);
  const right = connectorsThatStay(b);
  if (left.size !== right.size) return false;
  for (const id of left) if (!right.has(id)) return false;
  return true;
}

export function answeringRun(
  pending: AgentPendingQuestion | null,
  conversationPath: string,
  mcpServerIds?: readonly string[],
): AgentPendingQuestion | null {
  if (!pending) return null;
  if (pending.conversationPath !== conversationPath) return null;
  return sameConnectorScope(pending.mcpServerIds, mcpServerIds) ? pending : null;
}

export function pendingQuestionFrom(
  res: AgentCommandResult,
  runId: string,
  composerScope?: readonly string[],
): AgentPendingQuestion | null {
  if (!res.success || !res.question) return null;
  const mcpServerIds = composerScope?.length ? composerScope : res.mcpServerIds;
  return {
    runId,
    conversationPath: res.filePath ?? '',
    question: res.question,
    ...(mcpServerIds?.length ? { mcpServerIds } : {}),
  };
}

export function pendingQuestionAfterListChange(
  pending: AgentPendingQuestion | null,
  listedPaths: readonly string[],
): AgentPendingQuestion | null {
  if (!pending?.conversationPath) return pending;
  const key = conversationMoveKey(pending.conversationPath);
  return listedPaths.some((listed) => conversationMoveKey(listed) === key) ? pending : null;
}

export function dropQuestionOfRemovedConversation(listedPaths: readonly string[]): void {
  const { pendingQuestion, setPendingQuestion } = useAgentRunStore.getState();
  if (pendingQuestionAfterListChange(pendingQuestion, listedPaths) === null && pendingQuestion) setPendingQuestion(null);
}

export interface AgentChoicePick {
  runId: string;
  text: string;
}

export function choiceAnswer(
  pending: AgentPendingQuestion | null,
  pick: AgentChoicePick,
): AgentPendingQuestion | null {
  return pending?.runId === pick.runId ? pending : null;
}

export function withHelperStep(steps: readonly AgentHelperStep[] | undefined, step: AgentHelperStep): AgentHelperStep[] {
  const list = [...(steps ?? [])];
  if (!step.status) return [...list, step];
  const at = list.findIndex((entry) => !entry.status
    && entry.tool === step.tool && entry.param === step.param && entry.doing === step.doing);
  if (at < 0) return [...list, step];
  list[at] = step;
  return list;
}

function helperPatch(row: AgentTraceTurn | undefined, step: AgentHelperStep, helperStep?: number): Partial<AgentTraceTurn> {
  const helperSteps = withHelperStep(row?.helperSteps, step);
  const owner = row?.researchOwner;
  if (step.status) {
    return owner && !owner.settled && owner.helperStep === helperStep
      ? { helperSteps, researchOwner: { ...owner, settled: true } }
      : { helperSteps };
  }
  if (owner && !owner.settled) return { helperSteps };
  return { helperSteps, stage: undefined, research: undefined, researchOwner: undefined };
}

function researchPatch(progress: ResearchProgress, helperStep?: number): Partial<AgentTraceTurn> {
  return helperStep === undefined
    ? { research: progress, researchOwner: undefined }
    : { research: progress, researchOwner: { helperStep, settled: false } };
}

interface AgentRunStore {
  resumable: AgentRunSummary[];
  traces: Record<string, AgentTraceTurn[]>;
  plans: Record<string, AgentPlanState>;
  synthesizing: Record<string, true>;
  runViews: Record<string, AgentRunView>;
  pendingQuestion: AgentPendingQuestion | null;
  setResumable: (list: AgentRunSummary[]) => void;
  setPendingQuestion: (pending: AgentPendingQuestion | null) => void;
  setRunOpen: (runId: string, open: boolean) => void;
  applyTrace: (payload: AgentTracePayload) => void;
}

export const useAgentRunStore = create<AgentRunStore>((set) => ({
  resumable: [],
  traces: {},
  plans: {},
  synthesizing: {},
  runViews: {},
  pendingQuestion: null,

  setResumable: (list) => set({ resumable: list }),
  setPendingQuestion: (pending) => set({ pendingQuestion: pending }),
  setRunOpen: (runId, open) => set((state) => {
    const view = state.runViews[runId];
    return view ? { runViews: { ...state.runViews, [runId]: { ...view, open } } } : state;
  }),

  applyTrace: ({ runId, event }) => set((state) => {
    if (event.kind === 'done' || event.kind === 'question' || event.kind === 'failed' || event.kind === 'cancelled') {
      const abandoned = event.kind === 'failed' || event.kind === 'cancelled';
      const view = state.runViews[runId];
      const live = runId in state.traces || runId in state.synthesizing || runId in state.plans;
      if (!live && !(abandoned && view)) return state;
      const runViews = { ...state.runViews };
      if (abandoned) delete runViews[runId];
      else if (view && !view.ending) {
        const plan = state.plans[runId];
        const stage = state.traces[runId]?.at(-1)?.stage?.label;
        runViews[runId] = {
          ...view,
          ending: {
            steps: state.traces[runId] ?? [],
            synthesizing: runId in state.synthesizing,
            ...(plan ? { plan } : {}),
            ...(stage ? { stage } : {}),
          },
        };
      }
      const traces = { ...state.traces };
      const synthesizing = { ...state.synthesizing };
      const plans = { ...state.plans };
      delete traces[runId];
      delete synthesizing[runId];
      delete plans[runId];
      return { traces, synthesizing, plans, runViews };
    }
    if (event.kind === 'started') {
      const open = state.runViews[runId]?.open;
      return { runViews: withRunView(state.runViews, runId, { startedAt: event.at, ...(open ? { open } : {}) }) };
    }
    if (event.kind === 'synthesizing') {
      return { synthesizing: { ...state.synthesizing, [runId]: true } };
    }
    if (event.kind === 'plan') {
      return { plans: { ...state.plans, [runId]: { steps: event.steps, done: event.done } } };
    }
    const turns = (state.traces[runId] ?? []).slice();
    const idx = turns.findIndex((t) => t.turn === event.turn);
    if (event.kind === 'answered' && idx < 0) return state;
    const patch: Partial<AgentTraceTurn> =
      event.kind === 'thinking' ? { status: 'thinking', ...(event.provider ? { provider: event.provider } : {}) }
      : event.kind === 'tool'
        ? {
          tool: event.tool,
          config: event.config,
          status: 'running',
          ...(event.thought ? { thought: event.thought } : {}),
          ...(event.doing ? { doing: event.doing } : {}),
        }
      : event.kind === 'stage' ? { stage: { label: event.label, ...(event.detail ? { detail: event.detail } : {}) } }
      : event.kind === 'answered' ? { stage: undefined }
      : event.kind === 'research' ? researchPatch(event.progress, event.helperStep)
      : event.kind === 'helper' ? helperPatch(turns[idx], event.step, event.helperStep)
      : {
        tool: event.tool,
        status: event.status,
        preview: event.preview,
        stage: undefined,
        ...(event.tool === 'delegate' ? { research: undefined, researchOwner: undefined } : {}),
      };
    if (idx >= 0) turns[idx] = { ...turns[idx], ...patch };
    else turns.push({ turn: event.turn, status: 'thinking', ...patch });
    const title = event.kind === 'tool' ? event.doing
      : event.kind === 'helper' && !event.step.status ? event.step.doing
      : undefined;
    const view = state.runViews[runId];
    return {
      traces: { ...state.traces, [runId]: turns },
      ...(title && view ? { runViews: { ...state.runViews, [runId]: { ...view, title } } } : {}),
    };
  }),
}));
