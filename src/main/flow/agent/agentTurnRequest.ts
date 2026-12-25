import { AGENT_NOTE_TOOL } from '../../../shared/types';
import { sendLog } from '../../helpers';
import type { ByokToolResult } from '../../providers/byokCore';
import { MAX_BATCH_CALLS } from './agentBatch';
import {
  buildDeltaParts, buildHeldDeltaParts, buildTurnPrompt, deltaRuleNotices, historyThatFits, joinDelta, planComplete,
  reestimateNotice, renderScratch, scratchFitFor, scratchRebuildCost, SCRATCH_TOTAL_BUDGET, selfAssessedStepCap, turnPromptHeads,
} from './agentPrompts';
import type { DeltaRuleState, HeldFinish, TurnPromptOptions } from './agentPrompts';
import { RUNTIME_CONTEXT_MAX } from './agentRunSetup';
import { slotsNow } from './agentRunState';
import type { RunContext } from './agentRunState';
import { reloadedSkillPage } from './agentSkillTool';
import { scopeHasFlowTools } from './agentTools';
import { awaitingCalls, resetByokTranscript, transcriptChars } from './byokTranscript';
import { renderRuntimeContext } from './contractRegistry';
import { heldFinishNotAccepted, resultsForCalls } from './nativeFunctions';
import { ANSWER_SET_ASIDE, userNotesBlock } from './userNotesPrompt';
import { writesAllFailed } from './writeOutcome';

export interface LastCalls {
  batchSize: number;
  observationCut: boolean;
  deltaObservationCut: boolean;
}

interface TurnInputs {
  turn: number;
  mustFinish: boolean;
  canAsk: boolean;
  stalled: boolean;
  pendingHold: { missing: string } | null;
  reestimate: Readonly<{ offered: boolean; used: boolean }>;
  last: LastCalls;
  notes: readonly string[];
  setAside: boolean;
  rulesBefore: DeltaRuleState | null;
  startOver: boolean;
}

interface TurnRequest {
  basePrompt: string;
  basePromptHeads?: number[];
  sessionPrompt: string | undefined;
  toolResults: readonly ByokToolResult[];
  turnOptions: TurnPromptOptions;
  rules: DeltaRuleState;
}

export async function buildTurnRequest({ run, state, callCtx }: RunContext, inputs: TurnInputs): Promise<TurnRequest> {
  const { turn, mustFinish, canAsk, stalled, pendingHold, reestimate, last, notes, setAside, rulesBefore, startOver } = inputs;
  const {
    providerUrl, options, lean, stepCap, readOnly, batchGrammar, answerLanguage, askable, mayAsk, toolScope, catalog, webTools,
    userMemory, currentRecap, hooks, chat, promptGoal, mcpEnabled, catalogForPrompt, summarised, readOnlyConnectors,
    userDataSources, pastConversations, changeTools, siteRules, earlierActions, history, delegateBatch,
  } = run;
  const turnsLeft = state.maxTurns - turn + 1;
  const held: HeldFinish | undefined = pendingHold && !mustFinish
    ? {
      missing: pendingHold.missing,
      stepsLeft: turnsLeft,
      ...(summarised ? { connectorHelp: true } : {}),
      ...(state.workingTools.size > 0 ? { workingTools: [...state.workingTools] } : {}),
    }
    : undefined;
  const reestimateText = reestimate.offered && !reestimate.used && !mustFinish
    ? reestimateNotice(turnsLeft, turn - 1, stepCap)
    : '';
  let stepsBeforeNotes = state.scratch.length;
  while (stepsBeforeNotes > 0 && state.scratch[stepsBeforeNotes - 1].tool === AGENT_NOTE_TOOL) stepsBeforeNotes--;
  const turnOptions: TurnPromptOptions = {
    goal: promptGoal,
    catalog: catalogForPrompt,
    builtinCatalogLength: catalog.length,
    scratch: state.scratch,
    mustFinish,
    lean,
    mcpGrammar: mcpEnabled,
    scratchSlots: slotsNow(run, state),
    stalled,
    offload: last.observationCut && toolScope.delegate === true,
    allowAsk: canAsk,
    ...(lean && askable && mayAsk && !canAsk && !mustFinish ? { askSpent: true } : {}),
    changeRules: mcpEnabled && changeTools,
    runtimeContext: changeTools ? renderRuntimeContext(run.ledger, RUNTIME_CONTEXT_MAX) : '',
    earlierActions,
    writesAllFailed: writesAllFailed(state.writes),
    userDataSources: mcpEnabled && userDataSources,
    pastConversations: mcpEnabled && pastConversations,
    plan: state.plan,
    deliverable: [...state.deliverables.keys()],
    userMemory,
    ...(currentRecap ? { currentRecap } : {}),
    ...(readOnlyConnectors.length > 0 ? { readOnlyConnectors } : {}),
    batchGrammar,
    delegate: toolScope.delegate === true,
    ...(delegateBatch > MAX_BATCH_CALLS ? { delegateBatch } : {}),
    ...(reestimateText ? { reestimate: reestimateText } : {}),
    ...(stepCap !== selfAssessedStepCap(lean) ? { stepCap } : {}),
    ...(readOnly ? { subagent: true } : {}),
    flowTools: scopeHasFlowTools(toolScope),
    webTools,
    ...(held ? { held } : {}),
    ...chat,
    answerLanguage,
    doingLanguage: options.doingLanguage,
    siteRules,
    ...(options.knowledgeOnly ? { knowledgeOnly: options.knowledgeOnly } : {}),
    ...(state.nativeMode ? { nativeTools: true } : {}),
  };
  const buildTurn = (h: string): string => buildTurnPrompt({ ...turnOptions, history: h });
  const turnHistory = historyThatFits(buildTurn, history, providerUrl);
  const fresh = setAside ? 0 : Math.min(last.batchSize, stepsBeforeNotes);
  const previous = state.scratch.slice(stepsBeforeNotes - fresh, stepsBeforeNotes);
  const scratchCeiling = lean
    ? Math.min(state.byok.scratchTotal, Math.max(state.byok.rebuild, scratchRebuildCost(state.scratch, previous.length)))
    : SCRATCH_TOTAL_BUDGET;
  const scratchFit = scratchFitFor(
    providerUrl,
    buildTurnPrompt({ ...turnOptions, scratch: [], history: turnHistory }),
    scratchCeiling,
  );
  let promptOptions: TurnPromptOptions = { ...turnOptions, history: turnHistory, scratchFit };
  let basePrompt = buildTurnPrompt(promptOptions);
  const rules: DeltaRuleState = {
    deliverable: [...state.deliverables.keys()],
    offload: last.deltaObservationCut && toolScope.delegate === true && !mustFinish && !planComplete(state.plan),
    runtimeContext: turnOptions.runtimeContext ?? '',
    planned: state.plan.steps.length > 0,
    reestimate: reestimate.offered ? reestimateText || rulesBefore?.reestimate || 'offered' : '',
  };
  const notices = rulesBefore ? deltaRuleNotices(rules, rulesBefore, state.nativeMode) : [];
  const said = notes.length > 0 ? userNotesBlock(notes, setAside) : '';
  const heldParts = held ? buildHeldDeltaParts(held, state.plan, writesAllFailed(state.writes), hooks, notices, state.nativeMode) : undefined;
  const deltaParts = heldParts
    ? said ? { ...heldParts, tail: `${heldParts.tail}\n\n${said}` } : heldParts
    : previous.length > 0 || said
      ? buildDeltaParts(previous, stepsBeforeNotes, mustFinish, turnOptions.stalled, state.plan, writesAllFailed(state.writes), providerUrl, hooks, notices, state.nativeMode, said)
      : undefined;
  const transcript = state.session.transcript;
  const awaiting = state.nativeMode && transcript ? awaitingCalls(transcript) : [];
  const heldUnsaid = !held && pendingHold !== null && awaiting.length === 1 && awaiting[0].name === 'finish';
  const callResults = deltaParts && awaiting.length > 0
    ? setAside ? awaiting.map((call) => ({ id: call.id, content: ANSWER_SET_ASIDE, isError: true }))
      : heldUnsaid ? heldFinishNotAccepted(awaiting[0]) : resultsForCalls(awaiting, deltaParts)
    : null;
  const unanswerable = awaiting.length > 0 && callResults === null;
  let toolResults: readonly ByokToolResult[] = callResults ?? [];
  let sessionPrompt: string | undefined = deltaParts && (callResults && !heldUnsaid ? deltaParts.tail : joinDelta(deltaParts));
  if (transcript && (transcript.messages.length === 0 || sessionPrompt === undefined || startOver
    || unanswerable || transcriptChars(transcript, sessionPrompt, toolResults) > state.byok.scratchTotal)) {
    if (transcript.messages.length > 0) {
      sendLog(`🗜️ [Agent] turn ${turn}: conversation rebuilt into one message — ${state.scratch.length} step(s), older ones condensed`);
    }
    resetByokTranscript(transcript, renderScratch(state.scratch, slotsNow(run, state), scratchFit.budget, scratchFit.measure).length);
    sessionPrompt = undefined;
    toolResults = [];
    const skillPage = await reloadedSkillPage(callCtx.builtins.skills, options.signal);
    if (skillPage) {
      promptOptions = { ...promptOptions, skillPage };
      basePrompt = buildTurnPrompt(promptOptions);
    }
  }
  return {
    basePrompt,
    ...(transcript ? { basePromptHeads: turnPromptHeads(basePrompt, promptOptions) } : {}),
    sessionPrompt,
    toolResults,
    turnOptions,
    rules,
  };
}
