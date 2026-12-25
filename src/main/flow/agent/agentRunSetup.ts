import type { FlowExecutorDeps } from '../types';
import { sendLog } from '../../helpers';
import { getProviderLabel } from '../../providers';
import { getMcpRegistry } from '../../mcp';
import { listAgentSkills } from '../../agentSkills/skillStore';
import { measureFor, promptCapFor } from '../../chat/conversationContext';
import { createLegalEvidence } from '../../legalResearch/legalEvidence';
import { OFFICE_TOOL_NAME } from '../../office/officeCommand';
import { AGENT_NOTE_TOOL, isByokTargetUrl } from '../../../shared/types';
import { BUILTIN_MAPS_SERVER_ID, BUILTIN_OFFICE_SERVER_ID, BUILTIN_YOBI_SERVER_ID } from '../../../shared/builtinConnectors';
import { asksForDeepResearch, asksForDetail } from '../../../shared/researchIntent';
import { limitToolScope } from './agentAccess';
import { logToolScope } from './agentAccessLog';
import { delegateBatchLimit, MAX_BATCH_CALLS } from './agentBatch';
import { byokBudgets } from './agentBudgets';
import { renderActionLines } from './actionOutcome';
import { connectorNotes, resolveToolContract } from './contractRegistry';
import { createLedger } from './evidenceLedger';
import { MCP_SCRATCH_RESERVE_SLOTS, mcpCatalogBudgetChars, mcpScratchReserveChars } from './mcpTools';
import { PRICE_SEARCH_BRIEF, PRICE_SKILL } from './agentPrice';
import {
  buildTurnPrompt, capGoalForProvider, CHANGE_RULES_EST, chatSections, finishHooks, fitChatToProvider, fitLinkedPageToProvider,
  fitReplyToProvider, INSTRUCTION_EST, leanPromptFor, PAST_CONVERSATIONS, planStepCap, readOnlyConnectorsSection,
  SCRATCH_IN_PROMPT, SCRATCH_IN_PROMPT_MCP_CAPPED,
  selfAssessedStepCap, siteFileRules, type ChatContext,
} from './agentPrompts';
import { catalogWithConnectors, connectForRun, reachConnectors } from './agentRunConnectors';
import type { AgentRunOptions } from './agentRunTypes';
import { agentWorkspaceDir, getAgentFileRoots } from './agentSandbox';
import { offeredSkills, renderSkillCatalog, SKILLS_CATALOG_BUDGET, SKILLS_CATALOG_BUDGET_BYOK } from './agentSkillTool';
import { buildToolCatalog, FULL_TOOL_SCOPE, readOnlyScope, scopeHasFlowTools, withMapsConnector } from './agentTools';
import type { AgentToolScope } from './agentTools';
import { isModelQuestion, isShellApproved } from './shellApproval';

export const MIN_TURN_BUDGET_MS = 30_000;

const DEFAULT_MAX_TURNS = 8;
const DEFAULT_MAX_TURNS_BYOK = 16;

function defaultMaxTurns(lean: boolean): number {
  return lean ? DEFAULT_MAX_TURNS_BYOK : DEFAULT_MAX_TURNS;
}

const PLAN_TURN_BASE = 2;
const PLAN_TURNS_PER_STEP = 2;

export function planTurnCeiling(steps: number, byok?: boolean): number {
  return planCeilingWithin(steps, defaultMaxTurns(byok === true), selfAssessedStepCap(byok === true));
}

export function planCeilingWithin(steps: number, floor: number, cap: number): number {
  if (steps <= 0) return floor;
  return Math.min(cap, Math.max(floor, PLAN_TURN_BASE + PLAN_TURNS_PER_STEP * steps));
}

const BROWSER_OBSERVATION_LIMIT = 3_500;
const BROWSER_DELTA_OBSERVATION_LIMIT = 24_000;

const MIN_EVIDENCE_ROOM = BROWSER_OBSERVATION_LIMIT;

export function catalogFitsInFull(providerUrl: string, scope: AgentToolScope, extraChars = 0): boolean {
  if (isByokTargetUrl(providerUrl)) return true;
  const room = promptCapFor(providerUrl) - INSTRUCTION_EST - MIN_EVIDENCE_ROOM;
  return buildToolCatalog(scope).length + extraChars <= room;
}

export function goalIsAskable(goal: string, options: Pick<AgentRunOptions, 'replyTo' | 'attachments'>): boolean {
  return /\p{L}/u.test(goal) || options.replyTo !== undefined || (options.attachments?.length ?? 0) > 0;
}

export const RUNTIME_CONTEXT_MAX = 600;
const EVIDENCE_HEADING_CHARS = 220;

async function runContextTokens(lean: boolean, providerUrl: string, options: AgentRunOptions): Promise<number | undefined> {
  if (!lean) return undefined;
  if (options.contextTokens !== undefined) return options.contextTokens;
  if (!options.getContextTokens) return undefined;
  return options.getContextTokens(providerUrl).catch(() => undefined);
}

function runSizes(lean: boolean, contextTokens: number | undefined) {
  const byok = byokBudgets(contextTokens);
  return {
    contextTokens,
    byok,
    observationLimit: lean ? byok.observationLimit : BROWSER_OBSERVATION_LIMIT,
    deltaObservationLimit: lean ? byok.observationLimit : BROWSER_DELTA_OBSERVATION_LIMIT,
  };
}

export type RunSizes = ReturnType<typeof runSizes>;

function runLimits(trimmedGoal: string, providerUrl: string, options: AgentRunOptions) {
  const lean = leanPromptFor(providerUrl);
  const pinnedMaxTurns = options.maxTurns === undefined ? undefined : Math.max(1, options.maxTurns);
  const turnFloor = pinnedMaxTurns === undefined && options.stepBudget ? options.stepBudget.initial : defaultMaxTurns(lean);
  const stepCap = pinnedMaxTurns === undefined && options.stepBudget ? options.stepBudget.cap : selfAssessedStepCap(lean);
  const planCap = planStepCap(lean);
  const readOnly = options.readOnly === true;
  const batchGrammar = !readOnly || lean;
  const answerLanguage = readOnly ? undefined : options.answerLanguage;
  const askable = goalIsAskable(trimmedGoal, options);
  const mayAsk = !readOnly && options.noQuestions !== true;
  return { lean, pinnedMaxTurns, turnFloor, stepCap, planCap, readOnly, batchGrammar, answerLanguage, askable, mayAsk };
}

async function runTools(trimmedGoal: string, providerUrl: string, options: AgentRunOptions, readOnly: boolean) {
  const holdsMaps = options.noConnectors !== true
    && (!options.allowedMcpServerIds || options.allowedMcpServerIds.includes(BUILTIN_MAPS_SERVER_ID))
    && !options.deniedMcpServerIds?.includes(BUILTIN_MAPS_SERVER_ID)
    && getMcpRegistry()?.getAgentTools().some((server) => server.serverId === BUILTIN_MAPS_SERVER_ID) === true;
  const baseScope = limitToolScope(withMapsConnector(options.toolScope ?? FULL_TOOL_SCOPE, holdsMaps));
  const skillsOffered = readOnly
    ? [...(options.subagentSkills ?? [])]
    : !(baseScope.builtins || baseScope.agentSkills)
      ? []
      : offeredSkills(options.skillEntries ?? await listAgentSkills().catch(() => []), trimmedGoal);
  const skillCatalog = renderSkillCatalog(skillsOffered, isByokTargetUrl(providerUrl) ? SKILLS_CATALOG_BUDGET_BYOK : SKILLS_CATALOG_BUDGET);
  const { agentSkills: _skillsAsked, ...scopeRest } = baseScope;
  const toolScope: AgentToolScope = readOnly
    ? { ...readOnlyScope(baseScope), ...(skillCatalog ? { agentSkills: true } : {}) }
    : { ...scopeRest, delegate: baseScope.builtins, ...(skillCatalog ? { agentSkills: true } : {}) };
  logToolScope(toolScope, scopeHasFlowTools(toolScope), options.readAnywhere === true);
  const skillSection = skillCatalog && skillsOffered.some((entry) => entry.name === PRICE_SKILL)
    ? `${PRICE_SEARCH_BRIEF}\n${skillCatalog}`
    : skillCatalog;
  const toolCatalog = buildToolCatalog(toolScope, !catalogFitsInFull(providerUrl, toolScope, skillSection.length));
  const catalog = skillSection ? `${toolCatalog}\n${skillSection}` : toolCatalog;
  const webTools = toolScope.skills.includes('research');
  return { baseScope, toolScope, skillsOffered, catalog, webTools };
}

function runUserWords(trimmedGoal: string, options: AgentRunOptions, readOnly: boolean) {
  const asked = (options.resumeFrom ?? []).filter((entry) => isModelQuestion(entry) && entry.observation);
  const askAnswers = asked.map((entry) => entry.observation);
  const lastAsked = asked.at(-1);
  const askPickedFirst = lastAsked !== undefined && isShellApproved(lastAsked);
  const resumedNotes = (options.resumeFrom ?? []).filter((entry) => entry.tool === AGENT_NOTE_TOOL && entry.observation)
    .map((entry) => entry.observation);
  const runWords = [trimmedGoal, ...askAnswers, ...resumedNotes].join('\n');
  const deepAsked = !readOnly && asksForDeepResearch(runWords);
  const detailAsked = !readOnly && !deepAsked && asksForDetail(runWords);
  return { asked, askAnswers, askPickedFirst, runWords, deepAsked, detailAsked };
}

export async function prepareRun(goal: string, providerUrl: string, deps: FlowExecutorDeps, options: AgentRunOptions) {
  const trimmedGoal = goal.trim();
  if (!trimmedGoal) throw new Error('Empty goal');

  const limits = runLimits(trimmedGoal, providerUrl, options);
  const { lean, readOnly, batchGrammar, answerLanguage } = limits;
  await connectForRun(options, readOnly);
  const tools = await runTools(trimmedGoal, providerUrl, options, readOnly);
  const { baseScope, toolScope, catalog } = tools;
  const memoryWith = (recap: string | undefined): string => (readOnly
    ? ''
    : [options.answerPrefs, options.userMemory, options.recapRule, recap]
      .map((block) => (block ?? '').trim()).filter(Boolean).join('\n'));
  const memoryForAnswer = memoryWith(options.currentRecap);
  const userMemory = lean ? memoryWith(undefined) : memoryForAnswer;
  const currentRecap = lean && !readOnly ? (options.currentRecap ?? '').trim() : '';
  const hooks = finishHooks(userMemory);
  const baseline = (over: { goal: string } & ChatContext): string => buildTurnPrompt({
    catalog, scratch: [], mustFinish: false, lean, allowAsk: true,
    userDataSources: true,
    pastConversations: options.ownConversations !== undefined,
    userMemory,
    ...(currentRecap ? { currentRecap } : {}),
    answerLanguage,
    doingLanguage: options.doingLanguage,
    ...(options.knowledgeOnly ? { knowledgeOnly: options.knowledgeOnly } : {}),
    batchGrammar,
    ...over,
  });
  const fitted = (context: ChatContext): string => baseline({ goal: trimmedGoal, ...context });
  const chat: ChatContext = readOnly ? {} : fitChatToProvider(providerUrl, fitReplyToProvider(providerUrl, fitLinkedPageToProvider(providerUrl, {
    ...(options.replyTo ? { replyTo: options.replyTo } : {}),
    ...(options.recentChat?.length ? { recentChat: options.recentChat } : {}),
    ...(options.chatRecap ? { chatRecap: true } : {}),
    ...(options.linkedPage ? { linkedPage: options.linkedPage } : {}),
    ...(options.attachedFiles?.length ? { attachedFiles: options.attachedFiles } : {}),
    ...(options.withheldConnectors?.length ? { withheldConnectors: options.withheldConnectors } : {}),
  }, fitted), fitted), fitted);
  const promptGoal = capGoalForProvider(providerUrl, trimmedGoal, baseline({ goal: '', ...chat }));
  const fileRoots = await getAgentFileRoots();
  const hasFileRead = baseScope.skills.includes('file_read');
  const readAnywhere = options.readAnywhere === true && hasFileRead;
  const workspaceDir = await agentWorkspaceDir();
  const providerLabel = getProviderLabel(providerUrl);
  const sizes = runSizes(lean, await runContextTokens(lean, providerUrl, options));
  const { contextTokens, byok, observationLimit } = sizes;
  if (lean && !readOnly) {
    sendLog(`📐 [Agent] BYOK context window ${contextTokens === undefined ? 'unknown' : `${contextTokens} tokens`} — transcript budget ${byok.scratchTotal} chars, observation ${byok.observationLimit}, token budget ${byok.tokenBudget}`);
  }

  const connectors = reachConnectors(options, readOnly);
  const { mcpIndex, mcpCandidate, shownIndex, readOnlyConnectors, changesRefused } = connectors;
  const legalEvidence = options.legalEvidence ?? createLegalEvidence();

  const words = runUserWords(trimmedGoal, options, readOnly);
  const ledger = createLedger(words.runWords, options.priorEvidence);
  const earlierActions = readOnly ? '' : renderActionLines(ledger.priorActions);
  const changeTools = !readOnly && mcpCandidate && shownIndex.handles
    .some((server) => server.tools.some((tool) => resolveToolContract(server.serverId, tool).risk({}) !== 'read'));
  const notes = mcpCandidate && !readOnly
    ? connectorNotes(shownIndex.handles.filter((server) => !changesRefused(server.serverId))).join('\n')
    : '';
  const pastConversations = options.ownConversations !== undefined
    && mcpIndex.handles.some((server) => server.serverId === BUILTIN_YOBI_SERVER_ID);
  const officeHandle = mcpCandidate && !readOnly
    ? mcpIndex.handles.find((server) => server.serverId === BUILTIN_OFFICE_SERVER_ID && server.tools.some((tool) => tool.name === OFFICE_TOOL_NAME))?.handle
    : undefined;
  const siteRules = siteFileRules(providerUrl, officeHandle);
  const officeServer = mcpIndex.handles.find((server) => server.serverId === BUILTIN_OFFICE_SERVER_ID)?.handle;
  const evidenceReserve = (earlierActions ? earlierActions.length + EVIDENCE_HEADING_CHARS : 0)
    + (changeTools ? CHANGE_RULES_EST + RUNTIME_CONTEXT_MAX + EVIDENCE_HEADING_CHARS : 0)
    + (pastConversations ? PAST_CONVERSATIONS.join('\n').length + 1 : 0)
    + (userMemory ? userMemory.length + 2 : 0)
    + (currentRecap ? currentRecap.length + 2 : 0)
    + readOnlyConnectorsSection(readOnlyConnectors).join('\n').length
    + (hooks ? hooks.length + 4 : 0)
    + (siteRules.length > 0 ? measureFor(providerUrl)(siteRules.join('\n')) + 2 : 0)
    + measureFor(providerUrl)(chatSections(chat).join('\n'));

  const { buildAgentHistory, byokHistoryMax, historyPromptCost, MCP_CATALOG_RESERVE } = await import('./agentContext');
  const history = chat.chatRecap ? '' : await buildAgentHistory({
    ...(options.conversationPath ? { conversationPath: options.conversationPath } : {}),
    ...(options.temporaryChat ? { temporaryChat: true } : {}),
    providerUrl,
    catalogLen: catalog.length,
    goalLen: promptGoal.length + evidenceReserve,
    ...(lean ? { byokMax: byokHistoryMax(byok.scratchTotal) } : {}),
    mcpReserve: mcpCandidate
      ? mcpScratchReserveChars(MCP_SCRATCH_RESERVE_SLOTS, observationLimit) + MCP_CATALOG_RESERVE
      : 0,
  });
  const historyCost = historyPromptCost(history, providerUrl);

  const mcpBudget = mcpCandidate
    ? mcpCatalogBudgetChars(providerUrl, catalog.length, promptGoal.length + evidenceReserve, MCP_SCRATCH_RESERVE_SLOTS, observationLimit, historyCost)
    : 0;
  const { mcpEnabled, catalogForPrompt, summarised } = catalogWithConnectors(connectors, { mcpBudget, notes, catalog, providerLabel });
  const scratchSlots = lean ? Number.POSITIVE_INFINITY : mcpEnabled ? SCRATCH_IN_PROMPT_MCP_CAPPED : SCRATCH_IN_PROMPT;
  const delegateBatch = lean && toolScope.delegate === true ? delegateBatchLimit(providerUrl) : MAX_BATCH_CALLS;
  const run = {
    trimmedGoal, providerUrl, deps, options, providerLabel,
    ...limits, ...tools, ...words,
    memoryForAnswer, userMemory, currentRecap, hooks, chat, promptGoal,
    fileRoots, hasFileRead, readAnywhere, workspaceDir,
    connectorGrants: connectors.grants, mcpRegistry: connectors.mcpRegistry, mcpIndex, mcpEnabled, catalogForPrompt, summarised,
    readOnlyConnectors, userDataSources: connectors.userDataSources, pastConversations, changeTools, officeServer, siteRules,
    legalEvidence, ledger, earlierActions, history, scratchSlots, delegateBatch,
  };
  return { run, sizes };
}

export type RunSetup = Readonly<Awaited<ReturnType<typeof prepareRun>>['run']>;
