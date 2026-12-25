import { AGENT_ASK_TOOL, AGENT_NOTE_TOOL, isByokTargetUrl } from '../../../shared/types';
import type { AgentCompletion, AgentTurnRecord } from '../../../shared/types';
import { isDeliverableSkill } from '../../../shared/flowSkillSchema';
import { LEGAL_ADVISOR_SKILL } from '../../../shared/legalAdvisor';
import { promptCapFor } from '../../chat/conversationContext';
import { sendLog } from '../../helpers';
import { OFFICE_TOOL_NAME, officeViaConnector } from '../../office/officeCommand';
import { ByokToolsUnsupported } from '../../providers/byokCore';
import { geminiCapFellSince } from '../../providers/geminiPromptTooLong';
import type { SearchAsker } from '../../search/types';
import { meterQueueWaits } from '../lanes';
import { FlowAbortError } from '../runtime';
import type { FlowExecutorDeps } from '../types';
import type { GoalIntent } from './actionGate';
import { createAddressRule, readsPrivate } from './addressRule';
import type { RuledCall } from './addressRule';
import { markAnswer } from './agentAccessLog';
import { budgetsAboveDefault, steppedDownBudgets, windowStepDownReason } from './agentBudgets';
import type { BuiltinDeps } from './agentBuiltins';
import type { AgentConfirmRequest, CallContext } from './agentCall';
import { createCitationPool, relinkCitations } from './agentCitations';
import { linksAsGiven } from './linksAsGiven';
import { decisionValidator } from './agentDecision';
import { legalReply, legalSourcesRead } from './agentLegalReply';
import { applyPlanUpdate, buildActionRepair, buildTranscriptRepair, hasMemorySection, planComplete } from './agentPrompts';
import type { DeltaRuleState, ScratchEntry } from './agentPrompts';
import { resumeAnswered } from './agentResumeApproved';
import { leftToUser } from './agentRunConnectors';
import { MIN_TURN_BUDGET_MS, planCeilingWithin, prepareRun } from './agentRunSetup';
import { openRunState, truncate } from './agentRunState';
import type { RunContext } from './agentRunState';
import { runTokens } from './agentRunTokens';
import type { AgentDecision, AgentRunOptions, AgentRunResult, RunEvidence } from './agentRunTypes';
import { skillsLoadedBefore } from './agentSkillTool';
import { runSubagent } from './agentSubagent';
import { synthesize } from './agentSynthesis';
import { AgentRunError, isHelpTool, scopeHasImageSearch, skillNamedTools } from './agentTools';
import type { AskGate } from './agentTools';
import { runTurnCalls } from './agentTurnCalls';
import { buildTurnRequest } from './agentTurnRequest';
import type { LastCalls } from './agentTurnRequest';
import { COMPLETE, finishCompletion, synthesisCompletion } from './completion';
import { markRedirected, wentUnanswered } from './confirmUnanswered';
import { agentFunctionSpecs, nativeToolsFor } from './nativeFunctions';
import { isModelQuestion, isRefusedByUser } from './shellApproval';
import { siteMadeFileError } from './siteMadeFile';
import { askJson, rejectedReplyPreview } from './structuredLlm';
import type { AskJsonResult } from './structuredLlm';

export {
  buildActionRepair, buildDeltaPrompt, buildFinishPrompt, buildTurnPrompt, historyThatFits,
  renderScratch, scratchFitFor, SCRATCH_IN_PROMPT, SCRATCH_TOTAL_BUDGET,
} from './agentPrompts';
export type { AgentPlan, PromptFit, ScratchEntry, TurnPromptOptions } from './agentPrompts';
export { AgentRunError, AgentScopeError, FULL_TOOL_SCOPE } from './agentTools';
export { AGENT_BYOK_TOKEN_BUDGET } from './agentBudgets';
export { repeatObservation, toolProgress } from './agentCallStep';
export { callKey, callSignature } from './callSignature';
export { connectorToolCalled, connectorWorkedWith, splitMcpIndex } from './agentRunConnectors';
export { catalogFitsInFull, goalIsAskable, planTurnCeiling } from './agentRunSetup';
export { SUBAGENT_LIGHT_CALLS, subagentLightNote, subagentReadSummary } from './agentSubagent';
export type { AgentWriteOutcome } from './writeOutcome';
export type { AgentToolScope } from './agentTools';
export type { McpConfirmRequest } from './mcpAction';
export type { AgentConfirmRequest, ShellConfirmRequest } from './agentCall';
export type { AgentProgress, AgentRunOptions, AgentRunResult } from './agentRunTypes';
export { answersAsResearched, mayAnswerAsResearched, researchCallContext, researchIsPart } from './agentResearchAnswer';
export type { ResearchAnswerContext } from './agentResearchAnswer';

const REESTIMATE_WITHIN = 2;

const DEFAULT_REASONING_TIMEOUT_MS = 120_000;
const DEFAULT_TOTAL_BUDGET_MS = 30 * 60_000;
const MAX_UNANSWERED_REFUND_MS = 10 * 60_000;
const STALL_THRESHOLD = 2;
const MAX_STALE_READS = 2;
const MAX_ASKS_PER_RUN = 2;
const MIN_TURNS_AFTER_RESUME = 3;

const MAX_IDLE_TURNS = 3;

const MAX_HOLDS_PER_RUN = 2;


export async function runAgent(
  goal: string,
  providerUrl: string,
  deps: FlowExecutorDeps,
  options: AgentRunOptions = {},
): Promise<AgentRunResult> {
  const { run, sizes } = await prepareRun(goal, providerUrl, deps, options);
  const {
    providerLabel, lean, pinnedMaxTurns, turnFloor, stepCap, planCap, readOnly, answerLanguage, askable, mayAsk,
    baseScope, toolScope, skillsOffered, askAnswers, askPickedFirst, userMemory, chat, fileRoots, hasFileRead,
    readAnywhere, workspaceDir, mcpRegistry, mcpIndex, mcpEnabled, officeServer, legalEvidence, ledger, history,
  } = run;
  let steppedDown = false;
  const stepDownWindow = (err: unknown, where: string): boolean => {
    if (!lean || steppedDown || !budgetsAboveDefault(state.byok)) return false;
    const reason = windowStepDownReason(err);
    if (!reason) return false;
    steppedDown = true;
    state.byok = steppedDownBudgets(state.byok);
    state.observationLimit = state.byok.observationLimit;
    state.deltaObservationLimit = state.byok.observationLimit;
    state.contextTokens = undefined;
    sendLog(`📉 [Agent] ${where}: ${reason === 'overflow' ? 'the request did not fit the model\'s window' : 'still rate limited'} — going on at today's sizes (transcript budget ${state.byok.scratchTotal} chars, observation ${state.byok.observationLimit}) and asking again`);
    return true;
  };

  let { runWords } = run;
  const evidenceOut = (): RunEvidence => ({ actions: [...ledger.actions], evidence: ledger.snapshot(true) });
  const reasoningTimeoutMs = deps.getResponseTimeoutMs?.() ?? DEFAULT_REASONING_TIMEOUT_MS;
  const budgetMs = Math.max(MIN_TURN_BUDGET_MS, options.totalBudgetMs ?? DEFAULT_TOTAL_BUDGET_MS);
  const startedAt = Date.now();
  const state = await openRunState(run, sizes);
  let pausedMs = 0;
  let unansweredMs = 0;
  const remainingMs = (): number => budgetMs - (Date.now() - startedAt - pausedMs);
  const askUser = async (request: AgentConfirmRequest): Promise<boolean> => {
    if (!options.onConfirm) {
      markAnswer(request, 'unapproved');
      return false;
    }
    if (options.signal?.aborted) throw new FlowAbortError();
    if (options.userNotes?.waiting()) {
      markRedirected(request);
      return false;
    }
    options.onTrace?.({ kind: 'stage', turn: state.activeStep, label: 'confirming' });
    const at = Date.now();
    try {
      return await options.onConfirm(request);
    } finally {
      const waited = Date.now() - at;
      const unanswered = wentUnanswered(request) ? Math.min(MAX_UNANSWERED_REFUND_MS - unansweredMs, waited) : 0;
      unansweredMs += unanswered;
      pausedMs += wentUnanswered(request) ? unanswered : waited;
      options.onTrace?.({ kind: 'answered', turn: state.activeStep });
    }
  };
  const ruledCall = ({ tool, config }: Pick<AgentTurnRecord, 'tool' | 'config'>): RuledCall =>
    ({ tool, config, ...(tool.startsWith('mcp:') ? { server: mcpIndex.byHandle.get(config.server ?? '') ?? null } : {}) });
  const addresses = options.addresses ?? createAddressRule();
  if (!options.addresses) {
    for (const text of [runWords, history, options.userMemory, JSON.stringify(chat), options.conversationAnswers, options.priorEvidence?.userWords]) {
      addresses.seen(text);
    }
    if (options.attachments?.length || options.attachedFiles?.length) addresses.readPrivate();
    for (const prior of options.priorSteps ?? []) addresses.settled(ruledCall(prior), prior.observation);
    for (const entry of options.resumeFrom ?? []) {
      addresses.settled(ruledCall(entry), entry.observation);
      if (entry.subagentSteps?.some(({ tool }) => readsPrivate(ruledCall({ tool, config: {} })))) addresses.readPrivate();
    }
  }
  let intent: GoalIntent | null = options.intent ?? null;
  let intentOpen = true;
  const gate = { blocked: 0, autoContext: 0 };

  const asker: SearchAsker | undefined = readOnly
    ? undefined
    : { words: runWords, history, ...(answerLanguage ? { uiLanguage: true } : {}) };
  const builtinCtx: BuiltinDeps = {
    deps,
    providerUrl,
    assessed: null,
    remainingMs,
    onStage: (label, detail) => options.onTrace?.({
      kind: 'stage', turn: state.activeStep, label, ...(detail ? { detail } : {}),
    }),
    ...(options.onFlowBuild ? { onBuild: options.onFlowBuild } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    ...(officeServer ? { officeServer } : {}),
    ...(options.onSaveFlow ? { saveFlow: options.onSaveFlow } : {}),
    ...(options.onReplaceFlow ? { replaceFlow: options.onReplaceFlow } : {}),
    ...(options.listFlows ? { listFlows: options.listFlows } : {}),
    ...(options.onRunFlow ? { runFlow: options.onRunFlow } : {}),
    ...(options.recipients ? { recipients: options.recipients } : {}),
    recentFlows: [...(options.conversationFlows ?? [])],
    userWords: () => runWords,
    ...(options.onConfirm ? { confirm: askUser } : {}),
    ...(options.flowApproval ? { holdFlows: options.flowApproval.hold } : {}),
    ...(options.onEnableFlow ? { enableFlow: options.onEnableFlow } : {}),
    ...(toolScope.delegate
      ? { runSubagent: (task: string, step: number) => runSubagent(ctx, task, step, { runAgent, treeTokens: tokens.spent }) }
      : {}),
    ...(toolScope.pictures && options.drawImage ? { drawImage: options.drawImage } : {}),
    ...(scopeHasImageSearch(toolScope) && options.searchImages ? { searchImages: options.searchImages } : {}),
    ...(toolScope.documents && options.exportFile ? { exportFile: options.exportFile } : {}),
    ...(toolScope.knowledge?.length ? { knowledge: toolScope.knowledge } : {}),
    legal: legalEvidence,
    ...(deps.onWidget ? { onWidget: deps.onWidget } : {}),
    ...(asker ? { asker } : {}),
    ...(toolScope.agentSkills
      ? { skills: { entries: skillsOffered, loaded: skillsLoadedBefore(skillsOffered, options.resumeFrom ?? []), shell: toolScope.skills.includes('shell'), namedTools: skillNamedTools(toolScope), ...(options.phoneChat ? { phoneChat: true } : {}), ...(officeServer ? { programRoutes: { [OFFICE_TOOL_NAME]: officeViaConnector(officeServer) } } : {}), ...(options.skillDirOf ? { dirOf: options.skillDirOf } : {}) } }
      : {}),
  };
  const citations = createCitationPool();
  const callCtx: CallContext = {
    addresses,
    citations,
    ...(asker ? { asker } : {}),
    deps,
    mcpIndex,
    mcpRegistry,
    ledger,
    runId: options.runId ?? '',
    intent: () => intent,
    askAnswers,
    askPickedFirst,
    gate,
    unattended: options.unattended === true,
    caller: { ...(options.bot ? { bot: options.bot } : {}), ...(options.phone ? { phone: true as const } : {}) },
    askUser,
    ...(options.shellApproval ? { deferShell: options.shellApproval } : {}),
    ...(options.trustedShell && (!options.unattended || options.shellApproval) ? { trustedShell: options.trustedShell } : {}),
    ...(options.connectorApproval ? { deferChanges: options.connectorApprovalServers ?? true } : {}),
    builtins: builtinCtx,
    fileRoots,
    ...(readAnywhere ? { readAnywhere: true } : {}),
    workspaceDir,
    remainingMs,
    ...(options.keepPictures ? { keepPictures: options.keepPictures } : {}),
    ...(options.keepDisplayText ? { keepDisplayText: options.keepDisplayText } : {}),
    ...(options.keepVideoList ? { keepVideoList: options.keepVideoList } : {}),
    ...(options.keepDocuments ? { keepDocuments: options.keepDocuments } : {}),
    ...(!hasFileRead || readAnywhere || options.ownConversations
      ? { callAccess: () => ({
        ...(hasFileRead ? {} : { localFiles: false, ownFiles: options.ownFiles?.() ?? [] }),
        ...(readAnywhere ? { readAnywhere: true } : {}),
        ...(options.ownConversations ? { ownConversations: options.ownConversations() } : {}),
      }) }
      : {}),
    ...(baseScope.documents === true ? {} : { deliversFiles: false }),
    ...(officeServer ? { officeServer } : {}),
    ...(options.onTrace ? { onTrace: options.onTrace } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  };

  const ctx: RunContext = { run, state, callCtx };
  const validateDecision = decisionValidator(ctx, () => intentOpen);
  const { saveEvidence } = options;
  if (saveEvidence) callCtx.saveActions = () => saveEvidence(ledger.snapshot());

  let lastRawDecision = '';
  let staleReads = 0;
  let rebuiltForCap = false;
  let startOver = false;
  let budgetSettled = false;

  let consecutiveErrors = 0;
  let invalidTurns = 0;
  let lastCalls: LastCalls = { batchSize: 1, observationCut: false, deltaObservationCut: false };
  let heldFinish: { title: string; content: string; missing: string; steps: number; progress: number; pending: boolean } | null = null;
  let holds = 0;
  let progressSteps = 0;
  const resumedGathered = (options.resumeFrom ?? []).filter((entry) => entry.status === 'ok' && !isHelpTool(entry.tool)).length;
  let idleTurns = 0;
  let stoppedIdle = false;
  const noProgress = (at: number, lastTurn: boolean, why: string): boolean => {
    idleTurns += 1;
    if (idleTurns < MAX_IDLE_TURNS || lastTurn || state.scratch.length === 0) return false;
    stoppedIdle = true;
    sendLog(`🛑 [Agent] turn ${at}: ${idleTurns} turns in a row without progress (${why}) — answering from what it has`);
    return true;
  };
  const reestimate = { offered: false, used: false };
  if (options.queueWaitIsFree) state.session.onQueued = (ms) => { pausedMs += ms; };
  const nativeSwitch = lean ? nativeToolsFor(providerUrl) : null;
  state.nativeMode = nativeSwitch?.on === true;
  if (nativeSwitch) {
    sendLog(nativeSwitch.on
      ? `🔧 [Agent] native tool calling: ${nativeSwitch.dialect}`
      : `🔧 [Agent] native tool calling: off (${nativeSwitch.reason})`);
  }
  const functionSpecs = state.nativeMode
    ? agentFunctionSpecs({ mcp: mcpEnabled, ask: askable && mayAsk, deliver: toolScope.skills.some(isDeliverableSkill), memory: hasMemorySection(userMemory), tools: toolScope.skills, textArguments: nativeSwitch?.on === true && nativeSwitch.dialect !== 'anthropic', skills: toolScope.agentSkills === true })
    : [];
  let ruleState: DeltaRuleState | null = null;
  const tokens = runTokens(run, state);
  let unsaidNotes: string[] = [];
  let answerSetAside = false;
  const fileUserNote = (text: string, turn: number): void => {
    const step = state.scratch.length + 1;
    state.scratch.push({ thought: '', tool: AGENT_NOTE_TOOL, config: {}, observation: text });
    runWords = `${runWords}\n${text}`;
    if (asker) asker.words = runWords;
    ledger.addUserWords(text);
    addresses.seen(text);
    sendLog(`✍️ [Agent] turn ${turn}: reading what the user wrote meanwhile (${text.length} chars)`);
    options.onTrace?.({ kind: 'tool', turn: step, tool: AGENT_NOTE_TOOL, config: {} });
    options.onTrace?.({ kind: 'observation', turn: step, tool: AGENT_NOTE_TOOL, status: 'ok', preview: truncate(text, 200) });
    options.onTurn?.({
      index: step, turn: turn - 1, thought: '', tool: AGENT_NOTE_TOOL, config: {}, observation: text, status: 'ok',
      at: new Date().toISOString(),
    });
  };
  const setAsideForNotes = (turn: number, mustFinish: boolean): boolean => {
    if (mustFinish || !options.userNotes?.waiting()) return false;
    answerSetAside = true;
    sendLog(`✍️ [Agent] turn ${turn}: answer set aside — the user wrote while it was being written`);
    return true;
  };
  const resumedTurns = (options.resumeFrom ?? []).reduce((max, entry) => Math.max(max, entry.turn ?? entry.index), 0);
  let turnsUsed = resumedTurns;
  if (resumedTurns > 0) state.maxTurns = Math.max(state.maxTurns, resumedTurns + MIN_TURNS_AFTER_RESUME);
  const legalActive = (): boolean => !readOnly
    && (builtinCtx.skills?.loaded.includes(LEGAL_ADVISOR_SKILL) === true || legalEvidence.items.length > 0);
  const answered = (title: string, answer: string, turns: number, completion: AgentCompletion): AgentRunResult => {
    const legal = legalActive();
    if (legal) answer = legalReply(answer, legalEvidence, runWords, (n) => citations.get(n) !== undefined);
    if (completion.status === 'partial') {
      sendLog(`🏁 [Agent] answered as partial (${completion.reason})${completion.missing ? ` — missing: ${completion.missing}` : ''}`);
    }
    const result = (step: ScratchEntry): string => step.deltaObservation || step.observation;
    const toOpen = state.scratch.filter((step) => leftToUser(mcpIndex, step.tool, step.config));
    const copied = linksAsGiven(answer, [runWords, history, ...state.scratch.map(result)], toOpen.map(result));
    const { text, sources } = relinkCitations(copied, citations);
    const shown = sources.length || !legal ? sources : legalSourcesRead(legalEvidence);
    return { kind: 'answer', title, answer: text, sources: shown, toolCalls: state.toolCalls, turns, writes: state.writes, completion, ...evidenceOut() };
  };

  if (options.signal?.aborted) throw new FlowAbortError();
  await resumeAnswered(ctx, resumedTurns);

  for (let turn = resumedTurns + 1; turn <= state.maxTurns; turn++) {
    if (options.signal?.aborted) throw new FlowAbortError();
    if (remainingMs() <= 0) break;
    const taken = options.userNotes?.take() ?? [];
    for (const note of taken) fileUserNote(note, turn);
    const notesNow = [...unsaidNotes, ...taken];
    const asideNow: boolean = answerSetAside;
    unsaidNotes = [];
    answerSetAside = false;
    const nextStep = state.scratch.length + 1;
    state.activeStep = nextStep;
    if (state.scratch.length > 0 && tokens.overCeiling()) break;

    const mustFinish = turn === state.maxTurns || remainingMs() < MIN_TURN_BUDGET_MS || tokens.overBudget();
    const askBudget = !mustFinish && mayAsk
      && state.scratch.filter(isModelQuestion).length < MAX_ASKS_PER_RUN;
    const canAsk = askBudget && askable;
    const askGate: AskGate = canAsk || (askBudget ? 'no_request' : false);
    const turnTimeoutMs = Math.max(10_000, Math.min(reasoningTimeoutMs, remainingMs()));
    const pendingHold = heldFinish?.pending ? heldFinish : null;
    if (lean && pinnedMaxTurns === undefined && !reestimate.used && !mustFinish && state.maxTurns < stepCap
      && state.maxTurns - turn + 1 <= REESTIMATE_WITHIN && state.plan.steps.length > 0 && !planComplete(state.plan)) {
      reestimate.offered = true;
    }
    const capAtBuild = promptCapFor(providerUrl);
    const request = await buildTurnRequest(ctx, {
      turn,
      mustFinish,
      canAsk,
      stalled: consecutiveErrors >= STALL_THRESHOLD || invalidTurns > 0,
      pendingHold,
      reestimate,
      last: lastCalls,
      notes: notesNow,
      setAside: asideNow,
      rulesBefore: ruleState,
      startOver,
    });
    startOver = false;
    const ruleStateBefore: DeltaRuleState | null = ruleState;
    ruleState = request.rules;
    options.onProgress?.({ stage: 'thinking' });
    options.onTrace?.({ kind: 'thinking', turn: nextStep, provider: providerLabel });

    const decisionStartedAt = Date.now();
    const queued = { ms: 0 };
    let decision: AskJsonResult<AgentDecision>;
    try {
      decision = await meterQueueWaits(queued, () => askJson<AgentDecision>({
        basePrompt: request.basePrompt,
        ...(request.basePromptHeads ? { basePromptHeads: request.basePromptHeads } : {}),
        sessionPrompt: request.sessionPrompt,
        session: state.session,
        providerUrl,
        deps,
        timeoutMs: turnTimeoutMs,
        validate: validateDecision(askGate),
        noJsonError: isByokTargetUrl(providerUrl) ? undefined : siteMadeFileError,
        implicitFinish: true,
        buildRepair: buildActionRepair({ ...request.turnOptions, history }, providerUrl),
        transcriptRepair: (error) => buildTranscriptRepair(error, state.nativeMode),
        ...(state.nativeMode ? { tools: functionSpecs, toolResults: request.toolResults } : {}),
        onReject: (error, attempt, preview) => {
          sendLog(`↻ [Agent] turn ${turn}: response rejected (${error}) — asking again (${attempt}); reply: "${preview}"`);
          options.onTrace?.({ kind: 'stage', turn: nextStep, label: 'repairing' });
        },
        signal: options.signal,
      }));
    } catch (err) {
      if (state.nativeMode && err instanceof ByokToolsUnsupported) {
        state.nativeMode = false;
        startOver = true;
        ruleState = ruleStateBefore;
        sendLog(`🔧 [Agent] turn ${turn}: native tool calling off — ${providerLabel} does not take tool calls; asking again in JSON text`);
        turn--;
        continue;
      }
      if (stepDownWindow(err, `turn ${turn}`)) {
        startOver = true;
        ruleState = ruleStateBefore;
        turn--;
        continue;
      }
      if (rebuiltForCap || !geminiCapFellSince(capAtBuild, err)) throw err;
      rebuiltForCap = true;
      ruleState = ruleStateBefore;
      unsaidNotes = notesNow;
      answerSetAside = asideNow;
      sendLog(`✂️ [Agent] turn ${turn}: ${providerLabel} takes only ${promptCapFor(providerUrl)} characters now — building the turn again`);
      turn--;
      continue;
    }
    const queuedMs = Math.round(queued.ms);
    const modelMs = Math.max(0, Date.now() - decisionStartedAt - queuedMs);
    const timing = { modelMs, ...(queuedMs > 0 ? { queuedMs } : {}) };

    if (!lean && !heldFinish?.pending && decision.raw && decision.raw === lastRawDecision) {
      staleReads++;
      if (staleReads > Math.max(MAX_STALE_READS, Math.ceil(state.maxTurns / 4))) {
        throw new AgentRunError(
          'stale_provider',
          'The provider kept returning its previous answer — the conversation could not be advanced',
          providerLabel,
        );
      }
      state.session.threadUrl = null;
      state.session.lost = false;
      sendLog(`♻️ [Agent] turn ${turn}: ${providerLabel} returned the previous answer verbatim — dropping the thread and retrying`);
      options.onTrace?.({ kind: 'stage', turn: nextStep, label: 'repeated' });
      turn--;
      continue;
    }
    lastRawDecision = decision.raw;
    turnsUsed = turn;
    if (heldFinish) heldFinish.pending = false;

    if (!decision.ok || !decision.value) {
      if (decision.raw) sendLog(`✖ [Agent] turn ${turn}: gave up on the reply (${decision.error ?? 'invalid'}); reply: "${rejectedReplyPreview(decision.raw)}"`);
      if (state.scratch.length === 0 && !heldFinish) {
        throw new AgentRunError(
          decision.reason ?? 'invalid_output',
          decision.error ?? 'The agent could not produce a valid action',
        );
      }
      invalidTurns += 1;
      if (noProgress(turn, mustFinish, 'no usable reply')) break;
      if (!mustFinish && state.scratch.length > 0 && invalidTurns < STALL_THRESHOLD) {
        sendLog(`↻ [Agent] turn ${turn}: no usable reply — going on to the next turn (${invalidTurns} in a row)`);
        ruleState = ruleStateBefore;
        if (pendingHold && !mustFinish) pendingHold.pending = true;
        unsaidNotes = notesNow;
        answerSetAside = asideNow;
        continue;
      }
      break;
    }
    invalidTurns = 0;

    const action = decision.value;
    const planWasEmpty = state.plan.steps.length === 0;
    const bornComplete = planWasEmpty && state.scratch.length === 0;
    applyPlanUpdate(state.plan, action.plan, bornComplete ? undefined : action.planDone, planCap);
    if (state.plan.steps.length > 0) {
      options.onTrace?.({ kind: 'plan', steps: [...state.plan.steps], done: [...state.plan.done] });
    }
    if (planWasEmpty && state.plan.steps.length > 0) {
      sendLog(`🗂️ [Agent] plan: ${state.plan.steps.map((step, i) => `${i + 1}. ${step}`).join(' | ')}`);
    }
    if (intentOpen) {
      intentOpen = false;
      if (action.intent) {
        intent = action.intent;
        options.onIntent?.(action.intent);
        sendLog(`🎯 [Agent] intent: change [${action.intent.change.join(', ')}], content ${action.intent.content}`);
      }
    }
    if (budgetSettled === false && !mustFinish) {
      budgetSettled = true;
      if (pinnedMaxTurns === undefined) {
        const asked = Math.min(action.stepsNeeded ?? 0, stepCap);
        const grown = Math.max(planCeilingWithin(state.plan.steps.length, turnFloor, stepCap), asked);
        if (grown > state.maxTurns) {
          const why = asked >= grown ? 'self-assessed' : `${state.plan.steps.length}-step plan`;
          sendLog(`🗂️ [Agent] ${why} — step limit raised ${state.maxTurns} → ${grown}`);
          state.maxTurns = grown;
          options.onStepBudget?.(state.maxTurns);
        }
      }
    } else if (reestimate.offered && !reestimate.used && !mustFinish && pinnedMaxTurns === undefined) {
      const grown = Math.min(action.stepsNeeded ?? 0, stepCap);
      if (grown > state.maxTurns) {
        reestimate.used = true;
        sendLog(`🗂️ [Agent] re-estimated — step limit raised ${state.maxTurns} → ${grown}`);
        state.maxTurns = grown;
        options.onStepBudget?.(state.maxTurns);
      }
    }

    if ((action.action === 'deliver' || action.action === 'finish' || action.action === 'ask_user')
      && setAsideForNotes(turn, mustFinish)) {
      continue;
    }

    if (action.action === 'deliver') {
      const answer = state.deliverables.get(action.from ?? 0) ?? '';
      if (answer) {
        sendLog(`📤 [Agent] delivering step ${action.from} verbatim (${answer.length} chars)`);
        return answered(action.title ?? '', answer, turn, COMPLETE);
      }
      sendLog(`⚠️ [Agent] deliver named step ${action.from} but no text was kept — synthesizing instead`);
      break;
    }

    if (action.action === 'finish') {
      if (action.implicit) {
        const content = action.content ?? '';
        sendLog(`📝 [Agent] turn ${turn}: prose reply taken as the answer (${content.length} chars)`);
        const completion = heldFinish !== null
          ? finishCompletion(false, heldFinish.missing || undefined, mustFinish)
          : finishCompletion(undefined, undefined, mustFinish);
        return answered(action.title ?? '', content, turn, completion);
      }
      const canHold = !readOnly && !mustFinish && state.maxTurns - turn >= 2 && !state.scratch.some(isRefusedByUser)
        && (heldFinish === null || (holds < MAX_HOLDS_PER_RUN && progressSteps > heldFinish.progress));
      if (action.done === false && canHold && !noProgress(turn, mustFinish, 'the finish said not done')) {
        holds += 1;
        heldFinish = {
          title: action.title ?? '', content: action.content ?? '', missing: action.missing ?? '',
          steps: state.scratch.length, progress: progressSteps, pending: true,
        };
        sendLog(`⏸️ [Agent] turn ${turn}: finish held — the model says the goal is not done${action.missing ? ` (${action.missing})` : ''}`);
        options.onTrace?.({ kind: 'stage', turn: nextStep, label: 'held' });
        continue;
      }
      return answered(action.title ?? '', action.content ?? '', turn, finishCompletion(action.done, action.missing, mustFinish));
    }

    if (action.action === 'ask_user') {
      const question = action.question ?? '';
      const choices = action.choices;
      sendLog(`❓ [Agent] pausing to ask the user: ${question}${choices ? ` [${choices.join(' | ')}]` : ''}`);
      options.onTurn?.({
        index: nextStep,
        turn,
        thought: action.thought,
        tool: AGENT_ASK_TOOL,
        config: { question, ...(choices ? { choices: JSON.stringify(choices) } : {}) },
        observation: '',
        status: 'ok',
        at: new Date().toISOString(),
        ...timing,
      });
      options.onTrace?.({ kind: 'question', question, ...(choices ? { choices } : {}) });
      return { kind: 'question', question, ...(choices ? { choices } : {}), toolCalls: state.toolCalls, turns: turn, ...evidenceOut() };
    }

    const outcome = await runTurnCalls(ctx, action, { turn, mustFinish, timing, gatheredBefore: resumedGathered + progressSteps });
    if (outcome.approval) {
      const { question, choices } = outcome.approval;
      return { kind: 'question', question, choices: [...choices], shellApproval: true, toolCalls: state.toolCalls, turns: turn, ...evidenceOut() };
    }
    const { results, researched } = outcome;
    consecutiveErrors = results.some((result) => result.status === 'ok') ? 0 : consecutiveErrors + 1;
    lastCalls = {
      batchSize: results.length,
      observationCut: results.some((result) => result.observation.length > state.observationLimit),
      deltaObservationCut: results.some((result) => result.observation.length > state.deltaObservationLimit),
    };
    const worked = results.filter((result) => result.status === 'ok' && !isHelpTool(result.label)).length;
    progressSteps += worked;
    if (worked > 0) idleTurns = 0;
    else if (!results.every((result) => isHelpTool(result.label)) && noProgress(turn, mustFinish, 'every call failed')) break;

    const noteWaits = !mustFinish && options.userNotes?.waiting() === true;
    if (!noteWaits && researched !== undefined) {
      sendLog(`📤 [Agent] research step ${nextStep} answers the goal as written — no rewrite turn`);
      const memoryLines = action.action === 'call_tool' ? action.memory : undefined;
      return answered('', memoryLines ? `${researched}\n\n${memoryLines}` : researched, turn, COMPLETE);
    }
  }

  if (heldFinish && state.scratch.length === heldFinish.steps) {
    sendLog('⏸️ [Agent] nothing new after the held finish — delivering it as written');
    return answered(heldFinish.title, heldFinish.content, turnsUsed, finishCompletion(false, heldFinish.missing || undefined, false));
  }
  if (state.scratch.length === 0) {
    throw new AgentRunError('step_limit', 'The agent reached the step limit without an answer');
  }
  options.onProgress?.({ stage: 'thinking' });
  options.onTrace?.({ kind: 'synthesizing' });
  if (state.plan.steps.length > 0 && !planComplete(state.plan)) {
    sendLog(`🗂️ [Agent] stopped with ${state.plan.done.length}/${state.plan.steps.length} plan items done — synthesizing from what it has`);
  }
  const final = await synthesize(ctx, Math.min(reasoningTimeoutMs, remainingMs()));
  return answered(final.title, final.content, turnsUsed, synthesisCompletion(stoppedIdle ? false : final.done, final.missing));
}
