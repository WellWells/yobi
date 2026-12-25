import { AGENT_ASK_TOOL } from '../../../shared/types';
import { isDeliverableSkill } from '../../../shared/flowSkillSchema';
import { sendLog } from '../../helpers';
import { unwrapStepOutput } from '../executor';
import { FlowAbortError } from '../runtime';
import type { FlowExecutorDeps } from '../types';
import { batchResource, isDelegateOnly, llmConcurrency, runScheduled, subagentShareMs } from './agentBatch';
import type { BatchCall, SkippedCall } from './agentBatch';
import { runTool } from './agentCall';
import { executeCall, planCall, skipCall } from './agentCallStep';
import type { CallTurn } from './agentCallStep';
import { forgetReadsBeside } from './agentRepeatGuard';
import { answersAsResearched, namesPage } from './agentResearchAnswer';
import type { ResearchAnswerContext } from './agentResearchAnswer';
import { MIN_TURN_BUDGET_MS } from './agentRunSetup';
import type { RunSetup } from './agentRunSetup';
import { addStep, noteConnectorUse, truncate } from './agentRunState';
import type { RunContext } from './agentRunState';
import type { AgentDecision, CallResult } from './agentRunTypes';
import { historyConfig, missingHistory, unaskedChart, withHistory } from './agentStockHistory';
import { subagentCapMs } from './agentSubagent';
import { isHelpTool } from './agentTools';
import { callKey } from './callSignature';
import { connectorApprovalConfig, flowApprovalConfig, shellApprovalConfig } from './shellApproval';
import type { ShellApprovalText } from './shellApproval';

type TurnItem = BatchCall | SkippedCall;

function isSkipped(item: TurnItem): item is SkippedCall {
  return !('action' in item);
}

async function addMissingHistory({ run, state, callCtx }: RunContext, results: CallResult[]): Promise<void> {
  const { deps, options } = run;
  if (!run.toolScope.skills.includes('stock') || callCtx.remainingMs() < MIN_TURN_BUDGET_MS) return;
  const { onStockChart } = deps;
  const quiet: FlowExecutorDeps = { ...deps, ...(onStockChart ? { onStockChart: (chart) => onStockChart(unaskedChart(chart)) } : {}) };
  for (const { at, symbol } of missingHistory(results.map((one) => ({ tool: one.label, config: one.config, observation: one.observation, ok: one.status === 'ok' })), state.scratch, state.historyTried)) {
    state.historyTried.add(symbol);
    const startedAt = Date.now();
    const config = historyConfig(symbol);
    try {
      const { output, subVars } = unwrapStepOutput('stock', await runTool('stock', config, quiet, callCtx.remainingMs(), options.signal));
      if (subVars.isFailed === '1') continue;
      run.ledger.addObservation(output);
      sendLog(`📈 [Agent] added the half-year of ${symbol} the model left out`);
      if (state.nativeMode) {
        results[at] = { ...results[at], observation: withHistory(results[at].observation, symbol, output) };
        continue;
      }
      const step = state.scratch.length + results.length + 1;
      results.push({ label: 'stock', config, thought: '', observation: output, status: 'ok', startedAt, ms: Date.now() - startedAt });
      options.onTrace?.({ kind: 'tool', turn: step, tool: 'stock', config });
      options.onTrace?.({ kind: 'observation', turn: step, tool: 'stock', status: 'ok', preview: truncate(output, 200) });
    } catch (err) {
      if (err instanceof FlowAbortError) throw err;
      sendLog(`📈 [Agent] the half-year of ${symbol} could not be read: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

async function runInOrder(ctx: RunContext, at: CallTurn, items: readonly TurnItem[], changes: ReadonlySet<TurnItem>): Promise<CallResult[]> {
  const done: CallResult[] = [];
  let held = '';
  for (const [index, item] of items.entries()) {
    const step = at.firstStep + index;
    if (isSkipped(item)) {
      done.push(skipCall(ctx, at, item, step));
      continue;
    }
    const change = changes.has(item);
    if (change && held) {
      const { label, config } = planCall(ctx.run, ctx.state, item);
      done.push(skipCall(ctx, at, { index, tool: label, error: `not run: an earlier change in this batch ${held}` }, step, config));
      continue;
    }
    const result = await executeCall(ctx, at, item, step);
    done.push(result);
    if (result.deferred) break;
    if (!change) continue;
    if (result.unsure) held = 'could not be confirmed';
    else if (result.status !== 'ok' || (result.write === true && result.landed !== true)) held = 'did not succeed';
  }
  return done;
}

function fileResults({ run, state }: RunContext, at: CallTurn, filed: readonly CallResult[]): void {
  const besideChange = at.batched && !at.sequential && filed.some((result) => result.changed);
  if (besideChange) forgetReadsBeside(state.repeats);
  filed.forEach((result, index) => {
    const step = at.firstStep + index;
    if (result.status === 'ok' && isDeliverableSkill(result.label) && result.observation.trim() && !result.foreign) {
      state.deliverables.set(step, result.answer ?? result.observation);
    }
    noteConnectorUse(run, state, result);
    const stored = addStep(state, { thought: result.thought, tool: result.label, config: result.config, observation: result.observation });
    const helped = state.subagentSteps.get(step);
    run.options.onTurn?.({
      index: step,
      turn: at.turn,
      thought: result.thought,
      ...(result.doing ? { doing: result.doing } : {}),
      ...(helped ? { subagentSteps: helped } : {}),
      tool: result.label,
      config: result.config,
      callKey: callKey(result.label, result.config),
      observation: stored,
      status: result.status,
      ...(result.notRun ? { notRun: result.notRun } : {}),
      ...(result.mayRetry ? { mayRetry: true as const } : {}),
      ...(result.changed ? { changed: result.changed } : besideChange ? { outdated: true as const } : {}),
      at: new Date(result.startedAt).toISOString(),
      ...(index === 0 ? at.timing : {}),
      toolMs: result.ms,
      ...(result.research ? { research: result.research } : {}),
    });
  });
}

function approvalOf({ options }: RunSetup, deferred: NonNullable<CallResult['deferred']>, config: Record<string, string>): {
  text: ShellApprovalText; store: (text: ShellApprovalText) => Record<string, string>; what: string;
} | undefined {
  return deferred.kind === 'shell'
    ? options.shellApproval && {
      text: options.shellApproval(deferred),
      store: (text: ShellApprovalText) => shellApprovalConfig(text, { command: deferred.command, shell: config.shell ?? '' }),
      what: `a shell command (${deferred.interpreter})`,
    }
    : deferred.kind === 'flowSave'
      ? options.flowApproval && {
        text: options.flowApproval.text(deferred),
        store: (text: ShellApprovalText) => {
          options.onPendingFlow?.(deferred.pending);
          return flowApprovalConfig(text);
        },
        what: `saving the flow "${deferred.pending.flow.name}"`,
      }
      : options.connectorApproval && {
        text: options.connectorApproval(deferred),
        store: (text: ShellApprovalText) => connectorApprovalConfig(text, { serverId: deferred.serverId, name: deferred.toolName, arguments: deferred.args, ...(deferred.standsFor ? { standsFor: deferred.standsFor } : {}) }),
        what: `a change in ${deferred.serverName} (${deferred.toolName})`,
      };
}

interface DecidedTurn extends Pick<CallTurn, 'turn' | 'mustFinish' | 'timing'> {
  gatheredBefore: number;
}

type TurnCallsOutcome =
  | { approval: ShellApprovalText }
  | {
    approval?: undefined;
    results: readonly CallResult[];
    researched?: string;
  };

export async function runTurnCalls(ctx: RunContext, action: AgentDecision, { turn, mustFinish, timing, gatheredBefore }: DecidedTurn): Promise<TurnCallsOutcome> {
  const { run, state, callCtx } = ctx;
  const { options } = run;
  const calls: BatchCall[] = action.action === 'call_tools' ? action.calls : [action];
  const skipped = new Map((action.action === 'call_tools' ? action.skipped ?? [] : []).map((item) => [item.index, item]));
  const items: TurnItem[] = [];
  for (let position = 0, next = 0; position < calls.length + skipped.size; position++) {
    items.push(skipped.get(position) ?? calls[next++]);
  }
  const batched = items.length > 1;
  const sequential = batched && action.action === 'call_tools' && action.sequential === true;
  const changes = new Set<TurnItem>(action.action === 'call_tools' && action.changes
    ? action.calls.filter((_call, index) => action.changes?.[index] === true)
    : []);
  const firstStep = state.scratch.length + 1;
  const answerContext = (): ResearchAnswerContext => ({
    batched,
    readOnly: run.readOnly,
    prefsReshape: options.prefsReshapeAnswers === true,
    firstCall: gatheredBefore === 0,
    changesSomething: (callCtx.intent()?.change.length ?? 0) > 0,
    planItems: state.plan.steps.length,
    skillLoaded: (callCtx.builtins.skills?.loaded.length ?? 0) > 0,
    pageUnread: state.scratch.some((entry) => entry.observation.startsWith('ERROR') && namesPage(entry.config)),
  });
  const at: CallTurn = { turn, mustFinish, timing, action, firstStep, batched, sequential, answerContext, helpRefund: false };
  if (batched) {
    const notRun = skipped.size > 0 ? ` (${skipped.size} not run)` : '';
    sendLog(`🧺 [Agent] turn ${turn}: ${calls.length} calls ${sequential ? 'in order' : 'at once'}${notRun} — ${calls.map((call) => planCall(run, state, call).label).join(', ')}`);
  }

  const resources = items.map((item, index) => (isSkipped(item) ? `skipped:${index}` : batchResource(item, run.mcpIndex)));
  const llmCalls = resources.filter((resource) => resource === 'llm').length;
  const llmWidth = batched && !sequential && llmCalls > 0 ? llmConcurrency(run.providerUrl, isDelegateOnly(calls)) : 1;
  state.subagentBudgetMs = subagentShareMs(callCtx.remainingMs(), subagentCapMs(run.lean), llmCalls, llmWidth, MIN_TURN_BUDGET_MS);
  const results = sequential
    ? await runInOrder(ctx, at, items, changes)
    : batched
      ? await runScheduled(
          resources,
          (resource) => (resource === 'llm' ? llmWidth : 1),
          (index) => {
            const item = items[index];
            return isSkipped(item) ? Promise.resolve(skipCall(ctx, at, item, firstStep + index)) : executeCall(ctx, at, item, firstStep + index);
          },
        )
      : [await executeCall(ctx, at, calls[0], firstStep)];
  if (at.helpRefund && calls.every((call) => call.action !== 'call_mcp' && isHelpTool(call.tool ?? ''))) state.maxTurns += 1;

  const deferredAt = results.findIndex((result) => result.deferred !== undefined);
  const deferredResult = deferredAt >= 0 ? results[deferredAt] : undefined;
  const approval = deferredResult?.deferred && approvalOf(run, deferredResult.deferred, deferredResult.config);
  if (approval && deferredResult) {
    const { text } = approval;
    const config = approval.store(text);
    fileResults(ctx, at, results.slice(0, deferredAt));
    sendLog(`❓ [Agent] pausing to ask the user to approve ${approval.what}`);
    options.onTurn?.({
      index: firstStep + deferredAt,
      turn,
      thought: deferredResult.thought,
      ...(deferredResult.doing ? { doing: deferredResult.doing } : {}),
      tool: AGENT_ASK_TOOL,
      config,
      observation: '',
      status: 'ok',
      at: new Date().toISOString(),
      ...(deferredAt === 0 ? at.timing : {}),
    });
    options.onTrace?.({ kind: 'question', question: text.question, choices: [...text.choices] });
    return { approval: text };
  }

  await addMissingHistory(ctx, results);
  fileResults(ctx, at, results);
  return { results, ...(answersAsResearched(results[0], answerContext()) ? { researched: results[0].answer ?? '' } : {}) };
}
