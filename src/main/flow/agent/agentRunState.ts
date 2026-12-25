import { existsSync } from 'node:fs';
import type { AgentSubagentStep, SkillType } from '../../../shared/types';
import { sendLog } from '../../helpers';
import { byokImagesFor } from '../../providers/byokImages';
import type { ByokImage } from '../../providers/byokClient';
import { writesMade } from './actionOutcome';
import type { ByokBudgets } from './agentBudgets';
import { WRITE_TOOLS } from './agentCall';
import type { CallContext } from './agentCall';
import { applyPlanUpdate, emptyPlan } from './agentPrompts';
import type { AgentPlan, ScratchEntry } from './agentPrompts';
import { neverRan, repeatsFrom } from './agentRepeatGuard';
import type { RepeatGuard } from './agentRepeatGuard';
import { connectorToolCalled, connectorWorkedWith } from './agentRunConnectors';
import type { RunSetup, RunSizes } from './agentRunSetup';
import type { AgentRunOptions } from './agentRunTypes';
import { isAddedHistory } from './agentStockHistory';
import { subagentCapMs } from './agentSubagent';
import { createProviderSession } from './structuredLlm';
import type { ProviderSession } from './structuredLlm';
import { NO_WRITES } from './writeOutcome';
import type { AgentWriteOutcome } from './writeOutcome';

export interface RunState {
  maxTurns: number;
  contextTokens: number | undefined;
  byok: ByokBudgets;
  observationLimit: number;
  deltaObservationLimit: number;
  nativeMode: boolean;

  scratch: ScratchEntry[];
  session: ProviderSession;
  plan: AgentPlan;
  writes: AgentWriteOutcome;
  repeats: RepeatGuard;
  deliverables: Map<number, string>;

  activeStep: number;
  toolCalls: number;
  helpCalls: number;
  skillReads: number;
  deepUsed: boolean;
  digUsed: boolean;
  historyTried: Set<string>;

  subagentBudgetMs: number;
  subagentSteps: Map<number, AgentSubagentStep[]>;
  serversWorkedWith: Set<string>;
  workingTools: Set<string>;
}

export interface RunContext {
  run: RunSetup;
  state: RunState;
  callCtx: CallContext;
}

async function runImages(providerUrl: string, options: AgentRunOptions): Promise<readonly ByokImage[] | undefined> {
  const resumed = Boolean(options.resumeFrom?.length);
  try {
    return await byokImagesFor(providerUrl, resumed ? options.attachments?.filter((file) => existsSync(file)) : options.attachments, '[Agent]');
  } catch (err) {
    if (!resumed) throw err;
    sendLog(`⚠️ [Agent] Resumed without the attached images — ${err instanceof Error ? err.message : String(err)}`);
    return undefined;
  }
}

export async function openRunState(run: RunSetup, sizes: RunSizes): Promise<RunState> {
  const { options, providerUrl, lean, ledger } = run;
  const resumed = options.resumeFrom ?? [];
  const scratch: ScratchEntry[] = resumed.map((entry) => ({
    thought: entry.thought,
    tool: entry.tool,
    config: entry.config,
    observation: entry.observation,
  }));
  const changesBefore = ledger.priorActions.filter((record) => record.runId !== '' && record.runId === options.runId);
  const writes: AgentWriteOutcome = { ...NO_WRITES, ...writesMade(changesBefore) };
  const seen: StepMemory = { serversWorkedWith: new Set(), workingTools: new Set(), deepUsed: false, digUsed: false };
  for (const entry of resumed) {
    noteConnectorUse(run, seen, { label: entry.tool, config: entry.config, status: entry.status });
    if (entry.tool === 'research' && !neverRan(entry.observation)) noteDepth(run, seen, entry.config);
    if (!WRITE_TOOLS.has(entry.tool as SkillType) || (entry.status !== 'ok' && !entry.changed)) continue;
    writes.attempted += 1;
    if (entry.status === 'ok') writes.succeeded += 1;
    else writes.unconfirmed = (writes.unconfirmed ?? 0) + 1;
  }
  const plan: AgentPlan = emptyPlan();
  if (options.resumePlan) applyPlanUpdate(plan, options.resumePlan.steps, options.resumePlan.done, run.planCap);
  return {
    ...sizes,
    maxTurns: run.pinnedMaxTurns ?? run.turnFloor,
    nativeMode: false,
    scratch,
    session: lean
      ? createProviderSession(undefined, true, await runImages(providerUrl, options))
      : createProviderSession(options.attachments),
    plan,
    writes,
    repeats: repeatsFrom(run, changesBefore),
    deliverables: new Map(),
    activeStep: 0,
    toolCalls: scratch.length,
    helpCalls: 0,
    skillReads: 0,
    ...seen,
    historyTried: new Set(),
    subagentBudgetMs: subagentCapMs(lean),
    subagentSteps: new Map(),
  };
}

type StepMemory = Pick<RunState, 'serversWorkedWith' | 'workingTools' | 'deepUsed' | 'digUsed'>;

export function noteDepth(run: RunSetup, state: StepMemory, config: Record<string, string>): void {
  if (config.depth === 'deep') state.deepUsed = true;
  if (!run.deepAsked && config.depth === 'standard') state.digUsed = true;
}

export function noteConnectorUse(
  run: RunSetup,
  state: StepMemory,
  { label, config, status }: { label: string; config: Record<string, string>; status: 'ok' | 'error' },
): void {
  if (status !== 'ok') return;
  const tool = connectorToolCalled(label, config);
  if (tool) state.workingTools.add(tool);
  const server = connectorWorkedWith(run.mcpIndex, label, config);
  if (server) state.serversWorkedWith.add(server);
}

export function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n…[truncated ${text.length - limit} chars]`;
}

export function addStep(state: RunState, step: Omit<ScratchEntry, 'deltaObservation'>): string {
  const observation = truncate(step.observation, state.observationLimit);
  const forDelta = truncate(step.observation, state.deltaObservationLimit);
  state.scratch.push({ ...step, observation, ...(forDelta === observation ? {} : { deltaObservation: forDelta }) });
  return observation;
}

export function slotsNow(run: RunSetup, state: RunState): number {
  return run.scratchSlots + state.scratch.filter(isAddedHistory).length;
}
