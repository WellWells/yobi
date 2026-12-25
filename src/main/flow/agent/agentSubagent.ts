import type { AgentSubagentStep, AgentTraceEvent } from '../../../shared/types';
import { stepParam } from '../../../shared/agentStepLabel';
import { sendLog } from '../../helpers';
import { withLogTag } from '../../logScope';
import { measureTokens } from '../../tokenMeter';
import { FlowAbortError } from '../runtime';
import { withoutPermissionCall } from './agentAccessLog';
import type { BuiltinOutcome } from './agentBuiltins';
import { MIN_TURN_BUDGET_MS } from './agentRunSetup';
import type { RunContext } from './agentRunState';
import type { RunAgent } from './agentRunTypes';
import { callKey } from './callSignature';

export const SUBAGENT_LIGHT_CALLS = 1;

export function subagentLightNote(calls: number): string {
  return `NOTE: This subagent needed ${calls} tool call(s); when you can name the call, send it in "call_tools" yourself.`;
}

const SUBAGENT_MAX_TURNS = 8;
const SUBAGENT_MAX_TURNS_BYOK = 20;
const SUBAGENT_BUDGET_MS = 8 * 60_000;
const SUBAGENT_BUDGET_MS_BYOK = 12 * 60_000;

interface SubagentView {
  used: string[];
  at: Map<number, number>;
  researching: Set<number>;
  read: string[];
}

function shownSubagentStep({ callKey: _key, ...shown }: AgentSubagentStep): AgentSubagentStep {
  return shown;
}

const SUBAGENT_READ_LINES = 8;

export function subagentReadSummary(read: readonly string[]): string {
  if (read.length === 0) return '';
  const shown = read.slice(-SUBAGENT_READ_LINES);
  const more = read.length > shown.length ? `\n- (${read.length - shown.length} earlier read(s) not shown)` : '';
  return `\nREAD BEFORE IT STOPPED (do not read these again; use them or read what is still missing):${more}\n${shown.map((line) => `- ${line}`).join('\n')}`;
}

export function subagentCapMs(lean: boolean): number {
  return lean ? SUBAGENT_BUDGET_MS_BYOK : SUBAGENT_BUDGET_MS;
}

interface SubagentStart {
  runAgent: RunAgent;
  treeTokens: () => number | null;
}

function forwardSubagentEvent(
  { run: { options }, state }: RunContext,
  event: AgentTraceEvent,
  step: number,
  view: SubagentView,
): void {
  const { used, at: subagentAt, researching } = view;
  if (event.kind === 'research') {
    researching.add(event.turn);
    if (event.turn !== Math.max(...researching)) return;
    options.onTrace?.({ kind: 'research', turn: step, progress: event.progress, subagentStep: event.turn });
    return;
  }
  if (event.kind === 'stage') {
    options.onTrace?.({ kind: 'stage', turn: step, label: event.label, ...(event.detail ? { detail: event.detail } : {}) });
    return;
  }
  const steps = state.subagentSteps.get(step) ?? [];
  if (event.kind === 'observation') {
    researching.delete(event.turn);
    const at = subagentAt.get(event.turn);
    if (at === undefined || !steps[at]) return;
    if (event.status === 'ok') {
      const { tool, param } = steps[at];
      view.read.push(`${tool}${param ? ` (${param})` : ''}: ${event.preview.replace(/\s+/g, ' ').trim()}`);
    }
    const settled: AgentSubagentStep = { ...steps[at], status: event.status, ...(event.notRun ? { notRun: event.notRun } : {}) };
    state.subagentSteps.set(step, steps.map((existing, index) => (index === at ? settled : existing)));
    options.onTrace?.({ kind: 'subagent', turn: step, step: shownSubagentStep(settled), subagentStep: event.turn });
    return;
  }
  if (event.kind !== 'tool') return;
  used.push(event.tool);
  const param = stepParam(event.tool, event.config);
  const subagentStep: AgentSubagentStep = { tool: event.tool, ...(param ? { param } : {}), ...(event.doing ? { doing: event.doing } : {}) };
  subagentAt.set(event.turn, steps.length);
  state.subagentSteps.set(step, [...steps, { ...subagentStep, callKey: callKey(event.tool, event.config) }]);
  options.onTrace?.({ kind: 'subagent', turn: step, step: subagentStep, subagentStep: event.turn });
}

export async function runSubagent(ctx: RunContext, task: string, step: number, { runAgent, treeTokens }: SubagentStart): Promise<BuiltinOutcome> {
  const { state, callCtx } = ctx;
  const { providerUrl, deps, options, lean, baseScope, toolScope, readAnywhere, answerLanguage, skillsOffered, legalEvidence, ledger, connectorGrants } = ctx.run;
  const view: SubagentView = { used: [], at: new Map(), researching: new Set(), read: [] };
  const leadServers = [...state.serversWorkedWith];
  const { used } = view;
  const failed = (why: string): BuiltinOutcome => {
    sendLog(`❌ [Agent] subagent s${step} failed after ${used.length} call(s): ${why}`);
    return { observation: `ERROR: The subagent failed: ${why}${subagentReadSummary(view.read)}`, status: 'error' };
  };
  try {
    const { result: subagent, usage } = await measureTokens(() => withLogTag(`s${step}`, () => withoutPermissionCall(() => runAgent(task, providerUrl, deps, {
      readOnly: true,
      ...(lean ? { stepBudget: { initial: SUBAGENT_MAX_TURNS, cap: SUBAGENT_MAX_TURNS_BYOK } } : { maxTurns: SUBAGENT_MAX_TURNS }),
      totalBudgetMs: Math.max(MIN_TURN_BUDGET_MS, Math.min(callCtx.remainingMs(), state.subagentBudgetMs)),
      toolScope: baseScope,
      ...(options.ownFiles ? { ownFiles: options.ownFiles } : {}),
      ...(readAnywhere ? { readAnywhere: true } : {}),
      ...connectorGrants,
      ...(leadServers.length > 0 ? { leadMcpServerIds: leadServers } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
      ...(answerLanguage ? { doingLanguage: answerLanguage } : {}),
      ...(options.rejectLatinDoing ? { rejectLatinDoing: true } : {}),
      ...(toolScope.agentSkills && skillsOffered.length > 0 ? { subagentSkills: skillsOffered } : {}),
      legalEvidence,
      addresses: callCtx.addresses,
      ...(options.skillDirOf ? { skillDirOf: options.skillDirOf } : {}),
      ...(state.contextTokens !== undefined ? { contextTokens: state.contextTokens } : {}),
      ...(lean ? { treeTokens } : {}),
      onTrace: (event) => forwardSubagentEvent(ctx, event, step, view),
    }))));
    ledger.absorb(subagent.evidence);
    if (subagent.kind !== 'answer') return failed('it stopped without findings');
    sendLog(`🤝 [Agent] subagent finished after ${subagent.toolCalls} tool call(s)${usage ? `, ${usage.input + usage.output} token(s)` : ''}`);
    const tools = used.length > 0 ? ` (read with: ${[...new Set(used)].join(', ')})` : '';
    const gap = subagent.completion.status === 'partial'
      ? `\nINCOMPLETE — ${subagent.completion.missing ?? 'the subagent stopped at its step limit'}.`
      : '';
    const sources = (subagent.sources ?? []).map((source) => ({ title: source.title, link: source.url }));
    const light = subagent.toolCalls <= SUBAGENT_LIGHT_CALLS ? `\n${subagentLightNote(subagent.toolCalls)}` : '';
    return {
      observation: `Subagent findings${tools}:\n${subagent.title ? `${subagent.title}\n` : ''}${subagent.answer}${gap}${light}`,
      status: 'ok',
      ...(sources.length > 0 ? { sources } : {}),
    };
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    return failed(err instanceof Error ? err.message : String(err));
  }
}
