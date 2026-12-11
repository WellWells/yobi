import { AsyncResource } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import type {
  SkillType, AgentChatLine, AgentSubagentStep, AgentLinkedPage, AgentPendingFlow, AgentReplyContext, AgentTraceEvent, AgentTurnRecord,
  FlowBuildEvent, FlowDefinition, FlowExecutionResult,
} from '../../../shared/types';
import { AGENT_ASK_TOOL, AGENT_NOTE_TOOL, isByokTargetUrl } from '../../../shared/types';
import type { SearchAsker } from '../../search/types';
import { ANSWER_SET_ASIDE, userNotesBlock } from './userNotesPrompt';
import { stepParam } from '../../../shared/agentStepLabel';
import { isDeliverableSkill } from '../../../shared/flowSkillSchema';
import type { ResearchProgress } from '../../../shared/researchProgress';
import { asksForDeepResearch, asksForDetail, researchDepthFor } from '../../../shared/researchIntent';
import type { ResearchDepth } from '../../../shared/researchIntent';
import type { FlowExecutorDeps } from '../types';
import { FlowAbortError } from '../runtime';
import { sendLog } from '../../helpers';
import { withLogTag } from '../../logScope';
import { meterQueueWaits } from '../lanes';
import { currentScopeTokens, measureTokens } from '../../tokenMeter';
import { askJson, createProviderSession, rejectedReplyPreview } from './structuredLlm';
import type { AskJsonResult, ProviderSession, Validation } from './structuredLlm';
import {
  AGENT_FIELD_DEFAULTS, AGENT_HELP_TOOL, AgentRunError, AgentScopeError, buildToolCatalog, describeToolSpec, FULL_TOOL_SCOPE,
  isHelpTool, OPTS_MARKER, readOnlyScope, scopeHasFlowTools, scopeHasImageSearch, skillNamedTools, validateAgentAction, validateFinalAnswer,
  withMapsConnector,
} from './agentTools';
import type { AgentAction, AgentToolScope, AskGate, FinalAnswer } from './agentTools';
import {
  applyPlanUpdate, buildActionRepair, buildDeltaParts, buildFinishPrompt, buildHeldDeltaParts, buildRepairPrompt,
  buildTranscriptRepair, deltaRuleNotices, finishHooks, hasMemorySection, joinDelta, renderScratch,
  scratchRebuildCost,
  buildTurnPrompt, emptyPlan, historyThatFits, planComplete, scratchFitFor, SCRATCH_IN_PROMPT,
  SCRATCH_IN_PROMPT_MCP_CAPPED, SCRATCH_TOTAL_BUDGET,
  capGoalForProvider, CHANGE_RULES_EST, INSTRUCTION_EST, leanPromptFor, planStepCap, reestimateNotice,
  selfAssessedStepCap, siteFileRules, turnPromptHeads,
  chatSections, readOnlyConnectorsSection, fitChatToProvider, fitLinkedPageToProvider, type ChatContext,
} from './agentPrompts';
import { NON_LATIN_LETTER } from './agentDoing';
import { awaitingCalls, resetByokTranscript, transcriptChars } from './byokTranscript';
import { agentFunctionSpecs, heldFinishNotAccepted, nativeToolsFor, resultsForCalls } from './nativeFunctions';
import { ByokToolsUnsupported } from '../../providers/byokCore';
import type { ByokToolResult } from '../../providers/byokCore';
import { measureFor, promptCapFor } from '../../chat/conversationContext';
import type { AgentPlan, DeltaRuleState, HeldFinish, PromptFit, ScratchEntry, TurnPromptOptions } from './agentPrompts';
import { COMPLETE, finishCompletion, synthesisCompletion } from './completion';
import { LYRICS_LLM_REFUSAL, lyricsBarLlm } from './lyricsWordsGuard';
import type { AgentCompletion } from '../../../shared/types';
import { agentWorkspaceDir, getAgentFileRoots } from './agentSandbox';
import { maskSecrets } from './secretMask';
import { getProviderLabel } from '../../providers';
import { byokImagesFor } from '../../providers/byokImages';
import { geminiCapFellSince, resendIfGeminiCapFell } from '../../providers/geminiPromptTooLong';
import type { ByokImage } from '../../providers/byokClient';
import { getMcpRegistry } from '../../mcp';
import type { ConnectedServerTools } from '../../mcp/mcpRegistry';
import {
  buildMcpCatalog, buildMcpIndex, buildMcpSummary, describeMcpServer, describeMcpTool, findMcpServer, hasMcpTools, subIndex,
  mcpCatalogBudgetChars, MCP_SCRATCH_RESERVE_SLOTS, mcpScratchReserveChars,
  connectorCallFor, connectorNamedAsTool, validateMcpAction,
} from './mcpTools';
import type { McpAction, McpRuntimeIndex } from './mcpTools';
import { connectServersForRun } from './mcpConnectOnUse';
import { NO_WRITES, writesAllFailed } from './writeOutcome';
import { siteMadeFileError, unseenFileError, unseenFileInAnswer } from './siteMadeFile';
import { isOnlyMemoryEntries, MEMORY_ECHO_ERROR } from './memoryEcho';
import { OFFICE_TOOL_NAME, officeViaConnector, readsOfficeSkill } from '../../office/officeCommand';
import { BUILTIN_MAPS_SERVER_ID, BUILTIN_OFFICE_SERVER_ID } from '../../../shared/builtinConnectors';
import type { AgentWriteOutcome } from './writeOutcome';
import type { BuiltinDeps, BuiltinOutcome } from './agentBuiltins';
import type { DrawImage } from './agentDrawImage';
import type { SearchImages } from './agentImageSearch';
import type { ExportFile } from './agentExportFile';
import { SKILLS_CATALOG_BUDGET, SKILLS_CATALOG_BUDGET_BYOK, offeredSkills, reloadedSkillPage, renderSkillCatalog, skillsLoadedBefore } from './agentSkillTool';
import { PRICE_SEARCH_BRIEF, PRICE_SKILL } from './agentPrice';
import { listAgentSkills } from '../../agentSkills/skillStore';
import type { AgentSkillEntry } from '../../agentSkills/skillStore';
import { LEGAL_ADVISOR_SKILL } from '../../../shared/legalAdvisor';
import { createLegalEvidence, type LegalEvidence } from '../../legalResearch/legalEvidence';
import { legalReply, legalSourcesRead } from './agentLegalReply';
import type { FlowRef } from '../flowEdit';
import type { RecipientDirectory } from '../../../shared/botRecipients';
import { WRITE_TOOLS, runCall, shellInterpreter, shellTrustContext } from './agentCall';
import type { AgentConfirmRequest, CallContext, ShellConfirmRequest } from './agentCall';
import { shellTrustFor } from './shellTrust';
import type { TrustKey } from './shellTrust';
import { createAddressRule, readsPrivate } from './addressRule';
import type { AddressRule, RuledCall } from './addressRule';
import { createCitationPool, relinkCitations } from './agentCitations';
import type { CitationSource } from '../../../shared/citations';
import {
  CONNECTOR_CHANGE_NO_LONGER_ALLOWED, FLOW_SAVE_NO_LONGER_ALLOWED, SHELL_NO_LONGER_ALLOWED, connectorApprovalConfig,
  connectorApprovalOf, declinedConnectorObservation, declinedFlowObservation, declinedShellObservation, flowApprovalConfig,
  isFlowApproval, isModelQuestion, isShellAlwaysApproved, isShellApproved, shellApprovalConfig, shellApprovalOf,
} from './shellApproval';
import type { FlowHold, FlowSaveRequest } from './agentFlowShared';
import { commitHeldFlow, isPendingFlow } from './agentFlowHold';
import type { ShellApprovalText } from './shellApproval';
import type { McpConfirmRequest } from './mcpAction';
import {
  batchResource, delegateBatchLimit, subagentShareMs, isDelegateOnly, llmConcurrency, MAX_BATCH_CALLS, runScheduled, validateBatchAction,
} from './agentBatch';
import type { BatchAction, BatchCall, SkippedCall } from './agentBatch';
import { budgetsAboveDefault, byokBudgets, isContextOverflowError, steppedDownBudgets, windowStepDownReason } from './agentBudgets';
import { createLedger } from './evidenceLedger';
import type { ActionRecord, EvidenceSnapshot } from './evidenceLedger';
import type { GoalIntent } from './actionGate';
import { renderActionLines } from './actionOutcome';
import { connectorNotes, renderRuntimeContext, resolveToolContract } from './contractRegistry';

export {
  buildActionRepair, buildDeltaPrompt, buildFinishPrompt, buildTurnPrompt, historyThatFits,
  renderScratch, scratchFitFor, SCRATCH_IN_PROMPT, SCRATCH_TOTAL_BUDGET,
} from './agentPrompts';
export type { AgentPlan, PromptFit, ScratchEntry, TurnPromptOptions } from './agentPrompts';
export { AgentRunError, AgentScopeError, FULL_TOOL_SCOPE } from './agentTools';
export { AGENT_BYOK_TOKEN_BUDGET } from './agentBudgets';
export type { AgentWriteOutcome } from './writeOutcome';
export type { AgentToolScope } from './agentTools';
export type { McpConfirmRequest } from './mcpAction';
export type { AgentConfirmRequest, ShellConfirmRequest } from './agentCall';

type AgentDecision = AgentAction | McpAction | BatchAction;

interface CallResult {
  label: string;
  config: Record<string, string>;
  thought: string;
  doing?: string;
  observation: string;
  status: 'ok' | 'error';
  notRun?: 'limit';
  startedAt: number;
  ms: number;
  research?: ResearchProgress;
  deferred?: ShellConfirmRequest | McpConfirmRequest | FlowSaveRequest;
  write?: boolean;
  landed?: boolean;
  answer?: string;
  partial?: boolean;
  foreign?: boolean;
  unsourced?: boolean;
}

const DEFAULT_MAX_TURNS = 8;
const DEFAULT_MAX_TURNS_BYOK = 16;
const REESTIMATE_WITHIN = 2;

function defaultMaxTurns(lean: boolean): number {
  return lean ? DEFAULT_MAX_TURNS_BYOK : DEFAULT_MAX_TURNS;
}

export interface ResearchAnswerContext {
  batched: boolean;
  readOnly: boolean;
  prefsReshape: boolean;
  firstCall: boolean;
  changesSomething: boolean;
  planItems: number;
  skillLoaded?: boolean;
  pageUnread?: boolean;
}

export function answersAsResearched(result: CallResult, ctx: ResearchAnswerContext): boolean {
  if (result.label !== 'research' || result.status !== 'ok') return false;
  if (result.partial === true || result.foreign === true || result.unsourced === true) return false;
  if (!result.answer?.trim()) return false;
  return mayAnswerAsResearched(result.config, ctx);
}

function namesPage({ url, urls, arguments: args }: Record<string, string>): boolean {
  return !!url || !!urls || /https?:/.test(args ?? '');
}

export function mayAnswerAsResearched(config: Record<string, string>, ctx: ResearchAnswerContext): boolean {
  if (ctx.prefsReshape || ctx.skillLoaded || ctx.pageUnread) return false;
  return !researchIsPart(config, ctx);
}

export function researchIsPart(config: Record<string, string>, ctx: ResearchAnswerContext): boolean {
  if (ctx.batched || ctx.readOnly || ctx.changesSomething) return true;
  const said = config.answer;
  if (said === 'true') return false;
  if (said === 'false') return true;
  return !ctx.firstCall || ctx.planItems > 1;
}

export function researchCallContext(
  ctx: CallContext,
  tool: string,
  config: Record<string, string>,
  answer: ResearchAnswerContext,
): CallContext {
  if (tool !== 'research' || !ctx.asker || !researchIsPart(config, answer)) return ctx;
  return { ...ctx, asker: { ...ctx.asker, part: true } };
}

const DEFAULT_REASONING_TIMEOUT_MS = 120_000;
const DEFAULT_TOTAL_BUDGET_MS = 30 * 60_000;
const MIN_TURN_BUDGET_MS = 30_000;
const MAX_CONFIRM_REFUND_MS = 10 * 60_000;
const BROWSER_OBSERVATION_LIMIT = 3_500;
const BROWSER_DELTA_OBSERVATION_LIMIT = 24_000;

const MIN_EVIDENCE_ROOM = BROWSER_OBSERVATION_LIMIT;

export function catalogFitsInFull(providerUrl: string, scope: AgentToolScope, extraChars = 0): boolean {
  if (isByokTargetUrl(providerUrl)) return true;
  const room = promptCapFor(providerUrl) - INSTRUCTION_EST - MIN_EVIDENCE_ROOM;
  return buildToolCatalog(scope).length + extraChars <= room;
}
const SYNTH_MIN_TIMEOUT_MS = 45_000;
const STALL_THRESHOLD = 2;
const MAX_STALE_READS = 2;
const MAX_ASKS_PER_RUN = 2;

export function goalIsAskable(goal: string, options: Pick<AgentRunOptions, 'replyTo' | 'attachments'>): boolean {
  return /\p{L}/u.test(goal) || options.replyTo !== undefined || (options.attachments?.length ?? 0) > 0;
}

const RUNTIME_CONTEXT_MAX = 600;
const EVIDENCE_HEADING_CHARS = 220;
const MCP_SUMMARY_THRESHOLD = 20;
const OTHER_SERVERS_HEADING = `Also connected (not named; open one with "${AGENT_HELP_TOOL}", then call with "call_mcp"):`;
const LEAD_OTHER_SERVERS_HEADING = `Also connected (open one with "${AGENT_HELP_TOOL}", then call with "call_mcp"):`;

const MAX_HELP_CALLS_PER_RUN = 3;
const MAX_IDLE_TURNS = 3;

const MAX_HOLDS_PER_RUN = 2;

export function connectorToolCalled(label: string, config: Record<string, string>): string | undefined {
  if (!label.startsWith('mcp:') || !config.server) return undefined;
  return `${config.server}:${label.slice('mcp:'.length)}`;
}

export const SUBAGENT_LIGHT_CALLS = 1;

export function subagentLightNote(calls: number): string {
  return `NOTE: This subagent needed ${calls} tool call(s); when you can name the call, send it in "call_tools" yourself.`;
}

export function connectorWorkedWith(index: McpRuntimeIndex, label: string, config: Record<string, string>): string | undefined {
  if (label.startsWith('mcp:')) return findMcpServer(index, config.server ?? '')?.serverId;
  if (!isHelpTool(label)) return undefined;
  const wanted = (config.tool ?? '').trim();
  const colon = wanted.indexOf(':');
  return findMcpServer(index, colon > 0 ? wanted.slice(0, colon) : wanted)?.serverId;
}

export function splitMcpIndex(
  index: McpRuntimeIndex,
  named: readonly string[] | undefined,
  leadServerIds: readonly string[] | undefined,
  summarising: boolean,
): { shown: McpRuntimeIndex; others: McpRuntimeIndex | null; focus: 'named' | 'lead' | null } {
  if (named?.length) {
    return { shown: subIndex(index, (id) => named.includes(id)), others: subIndex(index, (id) => !named.includes(id)), focus: 'named' };
  }
  const lead = (leadServerIds ?? []).filter((id) => index.handles.some((server) => server.serverId === id));
  if (!summarising || lead.length === 0) return { shown: index, others: null, focus: null };
  return { shown: subIndex(index, (id) => lead.includes(id)), others: subIndex(index, (id) => !lead.includes(id)), focus: 'lead' };
}

const MAX_SKILL_READS_PER_RUN = 8;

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

const PLAN_TURN_BASE = 2;
const PLAN_TURNS_PER_STEP = 2;

export function planTurnCeiling(steps: number, byok?: boolean): number {
  return planCeilingWithin(steps, defaultMaxTurns(byok === true), selfAssessedStepCap(byok === true));
}

function planCeilingWithin(steps: number, floor: number, cap: number): number {
  if (steps <= 0) return floor;
  return Math.min(cap, Math.max(floor, PLAN_TURN_BASE + PLAN_TURNS_PER_STEP * steps));
}

export type AgentProgress =
  | { stage: 'thinking' }
  | { stage: 'tool'; tool: string; server?: string; depth?: string }
  | { stage: 'connecting'; server: string };

export interface AgentRunOptions {
  knowledgeOnly?: readonly string[];
  onProgress?: (progress: AgentProgress) => void;
  onTrace?: (event: AgentTraceEvent) => void;
  onFlowBuild?: (event: FlowBuildEvent) => void;
  onTurn?: (turn: AgentTurnRecord) => void;
  resumeFrom?: AgentTurnRecord[];
  resumePlan?: AgentPlan;
  conversationPath?: string;
  temporaryChat?: boolean;
  attachments?: string[];
  signal?: AbortSignal;
  userNotes?: { take: () => string[]; waiting: () => boolean };
  maxTurns?: number;
  stepBudget?: { initial: number; cap: number };
  totalBudgetMs?: number;
  queueWaitIsFree?: boolean;
  onConfirm?: (request: AgentConfirmRequest) => Promise<boolean>;
  trustedShell?: () => readonly TrustKey[];
  onShellAlwaysAllow?: (keys: readonly TrustKey[]) => void;
  onStepBudget?: (maxTurns: number) => void;
  onSaveFlow?: (flow: FlowDefinition) => Promise<FlowDefinition>;
  onReplaceFlow?: (flow: FlowDefinition) => Promise<FlowDefinition>;
  listFlows?: () => readonly FlowDefinition[];
  onRunFlow?: (flowId: string) => Promise<FlowExecutionResult>;
  conversationFlows?: readonly FlowRef[];
  recipients?: RecipientDirectory;
  flowApproval?: { hold: FlowHold; text: (request: FlowSaveRequest) => ShellApprovalText };
  pendingFlow?: AgentPendingFlow;
  onPendingFlow?: (pending: AgentPendingFlow | undefined) => void;
  onEnableFlow?: (flowId: string) => Promise<FlowDefinition | null>;
  mcpServerIds?: readonly string[];
  noConnectors?: boolean;
  allowedMcpServerIds?: readonly string[];
  deniedMcpServerIds?: readonly string[];
  leadMcpServerIds?: readonly string[];
  toolScope?: AgentToolScope;
  readOnly?: boolean;
  priorEvidence?: EvidenceSnapshot;
  priorSteps?: readonly Pick<AgentTurnRecord, 'tool' | 'config' | 'observation'>[];
  conversationAnswers?: string;
  addresses?: AddressRule;
  intent?: GoalIntent;
  onIntent?: (intent: GoalIntent) => void;
  runId?: string;
  unattended?: boolean;
  noQuestions?: boolean;
  shellApproval?: (request: ShellConfirmRequest) => ShellApprovalText;
  connectorApproval?: (request: McpConfirmRequest) => ShellApprovalText;
  connectorApprovalServers?: readonly string[];
  userMemory?: string;
  recapRule?: string;
  currentRecap?: string;
  replyTo?: AgentReplyContext;
  recentChat?: readonly AgentChatLine[];
  chatRecap?: boolean;
  linkedPage?: AgentLinkedPage;
  withheldConnectors?: readonly string[];
  attachedFiles?: readonly string[];
  answerPrefs?: string;
  prefsReshapeAnswers?: boolean;
  answerLanguage?: string;
  doingLanguage?: string;
  rejectLatinDoing?: boolean;
  drawImage?: DrawImage;
  searchImages?: SearchImages;
  keepPictures?: (files: readonly string[]) => Promise<void>;
  keepDisplayText?: (text: string, result?: string) => void;
  keepVideoList?: (link: string) => void;
  keepDocuments?: (files: readonly string[]) => Promise<void>;
  ownFiles?: () => readonly string[];
  readAnywhere?: boolean;
  exportFile?: ExportFile;
  skillEntries?: readonly AgentSkillEntry[];
  skillDirOf?: (name: string) => string | null;
  subagentSkills?: readonly AgentSkillEntry[];
  legalEvidence?: LegalEvidence;
  phoneChat?: boolean;
  getContextTokens?: (providerUrl: string) => Promise<number | undefined>;
  contextTokens?: number;
  treeTokens?: () => number | null;
}

async function runContextTokens(lean: boolean, providerUrl: string, options: AgentRunOptions): Promise<number | undefined> {
  if (!lean) return undefined;
  if (options.contextTokens !== undefined) return options.contextTokens;
  if (!options.getContextTokens) return undefined;
  return options.getContextTokens(providerUrl).catch(() => undefined);
}

interface RunEvidence {
  actions: ActionRecord[];
  evidence: EvidenceSnapshot;
}

export type AgentRunResult =
  | ({
    kind: 'answer'; title: string; answer: string; toolCalls: number; turns: number; writes: AgentWriteOutcome;
    sources?: CitationSource[];
    completion: AgentCompletion;
  } & RunEvidence)
  | ({
    kind: 'question'; question: string; choices?: string[]; toolCalls: number; turns: number;
    shellApproval?: boolean;
  } & RunEvidence);

function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n…[truncated ${text.length - limit} chars]`;
}

interface PlannedCall {
  label: string;
  config: Record<string, string>;
}

export function toolProgress(tool: string, config: Record<string, string>, server: string | undefined): AgentProgress {
  return {
    stage: 'tool',
    tool,
    ...(server ? { server } : {}),
    ...(tool === 'research' && config.depth ? { depth: config.depth } : {}),
  };
}

function planCall(action: BatchCall, providerUrl: string, depth: ResearchDepth): PlannedCall {
  if (action.action === 'call_mcp') {
    return {
      label: `mcp:${action.name}`,
      config: { server: action.server, arguments: JSON.stringify(action.arguments) },
    };
  }
  const config = action.config ?? {};
  const tool = action.tool as SkillType;
  if ((tool === 'llm' || tool === 'research') && !(config.provider ?? '').trim()) {
    config.provider = providerUrl;
  }
  for (const [key, value] of Object.entries(AGENT_FIELD_DEFAULTS[tool] ?? {})) {
    if (!(config[key] ?? '').trim()) config[key] = value;
  }
  if (tool === 'research') config.depth = researchDepthFor(depth, config.depth ?? '');
  return { label: tool, config };
}

export function callSignature(tool: string, config: Record<string, string>): string {
  const parts = Object.entries(config)
    .map(([key, value]) => [key, (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()] as const)
    .filter(([, value]) => value !== '')
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, value]) => `${key}=${value}`);
  return JSON.stringify([tool.toLowerCase(), ...parts]);
}

export function callKey(tool: string, config: Record<string, string>): string {
  return createHash('sha256').update(callSignature(tool, config)).digest('hex').slice(0, 12);
}

export function repeatObservation(tool: string, step: number, earlier?: string): string {
  const refusal = `ERROR: You already called ${tool} with these exact arguments in step ${step}, and calling it again cannot change the result.`;
  if (earlier !== undefined) {
    return [
      `${refusal} Here it is again — use it, or change the arguments substantially, use a different tool, or finish:`,
      earlier || '(empty)',
    ].join('\n');
  }
  return [
    refusal,
    'Its result is among this turn\'s calls. Do not repeat a call: change the arguments substantially,',
    'use a different tool, or finish with what you already have.',
  ].join(' ');
}

async function runImages(providerUrl: string, options: AgentRunOptions): Promise<readonly ByokImage[] | undefined> {
  try {
    return await byokImagesFor(providerUrl, options.attachments, '[Agent]');
  } catch (err) {
    if (!options.resumeFrom?.length) throw err;
    sendLog(`⚠️ [Agent] Resumed without the attached images — ${err instanceof Error ? err.message : String(err)}`);
    return undefined;
  }
}

async function synthesizeFinal(
  goal: string,
  scratch: ScratchEntry[],
  providerUrl: string,
  deps: FlowExecutorDeps,
  timeoutMs: number,
  lean: boolean,
  leanCeiling: number,
  scratchSlots: number,
  session: ProviderSession,
  history: string,
  plan: AgentPlan,
  noWriteLanded: boolean,
  actions: string,
  userMemory: string,
  chat: ChatContext,
  answerLanguage: string | undefined,
  subagent: boolean,
  signal?: AbortSignal,
): Promise<FinalAnswer> {
  const ceiling = lean ? leanCeiling : SCRATCH_TOTAL_BUDGET;
  const assemble = (over: { history?: string; scratch?: ScratchEntry[]; fit?: PromptFit } = {}): string =>
    buildFinishPrompt({
      goal,
      scratch: over.scratch ?? scratch,
      lean,
      scratchSlots,
      totalBudget: ceiling,
      history: over.history ?? '',
      plan,
      writesAllFailed: noWriteLanded,
      actions,
      userMemory,
      ...chat,
      answerLanguage,
      ...(subagent ? { subagent } : {}),
      ...(over.fit ? { scratchFit: over.fit } : {}),
    });
  const assembleFinish = (h: string): string => assemble({ history: h });
  const fitFor = (wrap: (prompt: string) => string, h: string): PromptFit =>
    scratchFitFor(providerUrl, wrap(assemble({ history: h, scratch: [] })), ceiling);
  const finishPrompt = (): string => {
    const finishHistory = historyThatFits(assembleFinish, history, providerUrl);
    return assemble({ history: finishHistory, fit: fitFor((prompt) => prompt, finishHistory) });
  };

  const result = await resendIfGeminiCapFell(() => askJson<FinalAnswer>({
    basePrompt: finishPrompt(),
    session: lean ? createProviderSession(undefined, false, session.images) : session,
    providerUrl,
    deps,
    timeoutMs,
    validate: validateFinalAnswer,
    buildRepair: (prevRaw, error) => {
      const wrap = (prompt: string): string => buildRepairPrompt(prevRaw, error, prompt);
      const build = (h: string): string => wrap(assemble({ history: h }));
      const h = historyThatFits(build, history, providerUrl);
      return wrap(assemble({ history: h, fit: fitFor(wrap, h) }));
    },
    signal,
  }), (cap) => sendLog(`✂️ [Agent] ${getProviderLabel(providerUrl)} takes only ${cap} characters now — building the answer again`));
  if (!result.ok || !result.value) {
    throw new AgentRunError(
      result.reason ?? 'invalid_output',
      result.error ?? 'The agent could not synthesize a valid answer',
    );
  }
  return result.value;
}

export async function runAgent(
  goal: string,
  providerUrl: string,
  deps: FlowExecutorDeps,
  options: AgentRunOptions = {},
): Promise<AgentRunResult> {
  const trimmedGoal = goal.trim();
  if (!trimmedGoal) throw new Error('Empty goal');

  const lean = leanPromptFor(providerUrl);
  const pinnedMaxTurns = options.maxTurns === undefined ? undefined : Math.max(1, options.maxTurns);
  const turnFloor = pinnedMaxTurns === undefined && options.stepBudget ? options.stepBudget.initial : defaultMaxTurns(lean);
  const stepCap = pinnedMaxTurns === undefined && options.stepBudget ? options.stepBudget.cap : selfAssessedStepCap(lean);
  let maxTurns = pinnedMaxTurns ?? turnFloor;
  const planCap = planStepCap(lean);
  const readOnly = options.readOnly === true;
  const batchGrammar = !readOnly || lean;
  const answerLanguage = readOnly ? undefined : options.answerLanguage;
  const askable = goalIsAskable(trimmedGoal, options);
  const mayAsk = !readOnly && options.noQuestions !== true;
  const holdsMaps = options.noConnectors !== true
    && (!options.allowedMcpServerIds || options.allowedMcpServerIds.includes(BUILTIN_MAPS_SERVER_ID))
    && !options.deniedMcpServerIds?.includes(BUILTIN_MAPS_SERVER_ID)
    && getMcpRegistry()?.getAgentTools().some((server) => server.serverId === BUILTIN_MAPS_SERVER_ID) === true;
  const baseScope = withMapsConnector(options.toolScope ?? FULL_TOOL_SCOPE, holdsMaps);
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
  const skillSection = skillCatalog && skillsOffered.some((entry) => entry.name === PRICE_SKILL)
    ? `${PRICE_SEARCH_BRIEF}\n${skillCatalog}`
    : skillCatalog;
  const toolCatalog = buildToolCatalog(toolScope, !catalogFitsInFull(providerUrl, toolScope, skillSection.length));
  const catalog = skillSection ? `${toolCatalog}\n${skillSection}` : toolCatalog;
  const webTools = toolScope.skills.includes('research');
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
    userMemory,
    ...(currentRecap ? { currentRecap } : {}),
    answerLanguage,
    doingLanguage: options.doingLanguage,
    ...(options.knowledgeOnly ? { knowledgeOnly: options.knowledgeOnly } : {}),
    batchGrammar,
    ...over,
  });
  const fitted = (context: ChatContext): string => baseline({ goal: trimmedGoal, ...context });
  const chat: ChatContext = readOnly ? {} : fitChatToProvider(providerUrl, fitLinkedPageToProvider(providerUrl, {
    ...(options.replyTo ? { replyTo: options.replyTo } : {}),
    ...(options.recentChat?.length ? { recentChat: options.recentChat } : {}),
    ...(options.chatRecap ? { chatRecap: true } : {}),
    ...(options.linkedPage ? { linkedPage: options.linkedPage } : {}),
    ...(options.attachedFiles?.length ? { attachedFiles: options.attachedFiles } : {}),
    ...(options.withheldConnectors?.length ? { withheldConnectors: options.withheldConnectors } : {}),
  }, fitted), fitted);
  const promptGoal = capGoalForProvider(providerUrl, trimmedGoal, baseline({ goal: '', ...chat }));
  const fileRoots = await getAgentFileRoots();
  const hasFileRead = baseScope.skills.includes('file_read');
  const readAnywhere = options.readAnywhere === true && hasFileRead;
  const workspaceDir = await agentWorkspaceDir();
  const providerLabel = getProviderLabel(providerUrl);
  let contextTokens = await runContextTokens(lean, providerUrl, options);
  let byok = byokBudgets(contextTokens);
  if (lean && !readOnly) {
    sendLog(`📐 [Agent] BYOK context window ${contextTokens === undefined ? 'unknown' : `${contextTokens} tokens`} — transcript budget ${byok.scratchTotal} chars, observation ${byok.observationLimit}, token budget ${byok.tokenBudget}`);
  }
  let observationLimit = lean ? byok.observationLimit : BROWSER_OBSERVATION_LIMIT;
  let deltaObservationLimit = lean ? byok.observationLimit : BROWSER_DELTA_OBSERVATION_LIMIT;
  let steppedDown = false;
  const stepDownWindow = (err: unknown, where: string): boolean => {
    if (!lean || steppedDown || !budgetsAboveDefault(byok)) return false;
    const reason = windowStepDownReason(err);
    if (!reason) return false;
    steppedDown = true;
    byok = steppedDownBudgets(byok);
    observationLimit = byok.observationLimit;
    deltaObservationLimit = byok.observationLimit;
    contextTokens = undefined;
    sendLog(`📉 [Agent] ${where}: ${reason === 'overflow' ? 'the request did not fit the model\'s window' : 'still rate limited'} — going on at today's sizes (transcript budget ${byok.scratchTotal} chars, observation ${byok.observationLimit}) and asking again`);
    return true;
  };

  const mcpRegistry = getMcpRegistry();
  const scopedIds = options.mcpServerIds;
  const noConnectors = options.noConnectors === true;
  const allowedIds = options.allowedMcpServerIds;
  const deniedIds = options.deniedMcpServerIds;
  if (mcpRegistry && !noConnectors && !readOnly) {
    await connectServersForRun(mcpRegistry, {
      ...(scopedIds?.length ? { declared: scopedIds } : {}),
      ...(allowedIds ? { allowed: allowedIds } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
      onConnecting: (server) => options.onProgress?.({ stage: 'connecting', server }),
    });
  }
  const changesRefused = (serverId: string): boolean => options.unattended === true
    && !(options.connectorApproval && (!options.connectorApprovalServers || options.connectorApprovalServers.includes(serverId)));
  const readsOnly = (server: ConnectedServerTools): ConnectedServerTools => (
    { ...server, tools: server.tools.filter((tool) => resolveToolContract(server.serverId, tool).risk({}) === 'read') }
  );
  const reachable = (noConnectors ? [] : mcpRegistry?.getAgentTools() ?? [])
    .filter((server) => !allowedIds || allowedIds.includes(server.serverId))
    .filter((server) => !deniedIds?.includes(server.serverId));
  const mcpServers = reachable.map((server) => (readOnly || changesRefused(server.serverId) ? readsOnly(server) : server));
  const readOnlyConnectors = readOnly ? [] : reachable
    .filter((server, index) => mcpServers[index].tools.length < server.tools.length)
    .map((server) => server.serverName);
  if (readOnlyConnectors.length > 0) {
    sendLog(`🔒 [Agent] change tools left out — this chat cannot approve them: ${readOnlyConnectors.join(', ')}`);
  }
  const mcpIndex = buildMcpIndex(mcpServers);
  const legalEvidence = options.legalEvidence ?? createLegalEvidence();
  const mcpCandidate = mcpRegistry !== null && hasMcpTools(mcpIndex);
  const declared = (scopedIds?.length ?? 0) > 0;
  const mcpToolTotal = mcpIndex.handles.reduce((sum, server) => sum + server.tools.length, 0);
  const manyTools = mcpCandidate && mcpToolTotal > MCP_SUMMARY_THRESHOLD;
  const { shown: shownIndex, others: otherIndex, focus } = splitMcpIndex(mcpIndex, scopedIds, options.leadMcpServerIds, manyTools);
  const userDataSources = mcpIndex.handles.some((server) => server.userData);
  if (declared && (!mcpCandidate || !hasMcpTools(shownIndex))) {
    throw new AgentScopeError('not-connected');
  }

  const asked = (options.resumeFrom ?? []).filter((entry) => isModelQuestion(entry) && entry.observation);
  const askAnswers = asked.map((entry) => entry.observation);
  const lastAsked = asked.at(-1);
  const askPickedFirst = lastAsked !== undefined && isShellApproved(lastAsked);
  const resumedNotes = (options.resumeFrom ?? []).filter((entry) => entry.tool === AGENT_NOTE_TOOL && entry.observation)
    .map((entry) => entry.observation);
  let runWords = [trimmedGoal, ...askAnswers, ...resumedNotes].join('\n');
  const deepAsked = !readOnly && asksForDeepResearch(runWords);
  const detailAsked = !readOnly && !deepAsked && asksForDetail(runWords);
  let deepUsed = false;
  let digUsed = false;
  const researchDepth = (): ResearchDepth => ({
    asked: deepAsked,
    detail: detailAsked,
    deepAvailable: !deepUsed,
    researched: scratch.some((entry) => entry.tool === 'research'),
    digAvailable: !digUsed,
  });
  const noteDepth = (config: Record<string, string>): void => {
    if (config.depth === 'deep') deepUsed = true;
    if (!deepAsked && config.depth === 'standard') digUsed = true;
  };
  const ledger = createLedger(runWords, options.priorEvidence);
  const evidenceOut = (): RunEvidence => ({ actions: [...ledger.actions], evidence: ledger.snapshot(true) });
  const earlierActions = readOnly ? '' : renderActionLines(ledger.priorActions);
  const changeTools = !readOnly && mcpCandidate && shownIndex.handles
    .some((server) => server.tools.some((tool) => resolveToolContract(server.serverId, tool).risk({}) !== 'read'));
  const notes = mcpCandidate && !readOnly
    ? connectorNotes(shownIndex.handles.filter((server) => !changesRefused(server.serverId))).join('\n')
    : '';
  const officeHandle = mcpCandidate && !readOnly
    ? mcpIndex.handles.find((server) => server.serverId === BUILTIN_OFFICE_SERVER_ID && server.tools.some((tool) => tool.name === OFFICE_TOOL_NAME))?.handle
    : undefined;
  const siteRules = siteFileRules(providerUrl, officeHandle);
  const officeServer = mcpIndex.handles.find((server) => server.serverId === BUILTIN_OFFICE_SERVER_ID)?.handle;
  const evidenceReserve = (earlierActions ? earlierActions.length + EVIDENCE_HEADING_CHARS : 0)
    + (changeTools ? CHANGE_RULES_EST + RUNTIME_CONTEXT_MAX + EVIDENCE_HEADING_CHARS : 0)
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
  const mcpHeading = declared
    ? 'MCP TOOLS — the user connected these servers for this conversation, so prefer one of them when it fits the request; if none fits, use your other tools. Call with "call_mcp":'
    : 'MCP TOOLS (external tools from your connected servers; call with "call_mcp"):';
  const mcpBriefFooter = `A line marked ${OPTS_MARKER} lists only its REQUIRED arguments; call "${AGENT_HELP_TOOL}" with "<server>:<tool>" for that tool's full entry and input schema.`;
  const leadRoom = mcpBudget - (mcpHeading.length + mcpBriefFooter.length + 2);
  const leadListing = focus === 'lead' && leadRoom > 0 ? buildMcpCatalog(shownIndex, leadRoom) : null;
  const leadRest = focus === 'lead' && otherIndex && hasMcpTools(otherIndex) ? buildMcpSummary(otherIndex) : '';
  const leadFits = leadListing !== null && leadListing.includedCount > 0 && leadListing.omitted === 0
    && leadRoom - leadListing.text.length - (leadRest ? LEAD_OTHER_SERVERS_HEADING.length + 2 + leadRest.length : 0) >= 0;
  if (focus === 'lead') {
    sendLog(leadFits
      ? `🗂️ [Agent] subagent: ${shownIndex.handles.length} connector(s) its lead used, listed in full`
      : '⚠️ [Agent] subagent: the connector(s) its lead used do not fit in full — summarising every connector');
  }
  const listIndex = focus === 'lead' && !leadFits ? mcpIndex : shownIndex;
  const restIndex = focus === 'lead' && !leadFits ? null : otherIndex;
  const restHeading = focus === 'lead' ? LEAD_OTHER_SERVERS_HEADING : OTHER_SERVERS_HEADING;
  const summarise = manyTools && focus !== 'named' && !leadFits;
  const mcpSectionHeading = summarise
    ? `MCP TOOLS (your connected servers — open one with "${AGENT_HELP_TOOL}", then call with "call_mcp"):`
    : mcpHeading;
  const mcpSectionFooter = summarise ? '' : mcpBriefFooter;
  const mcpOverhead = mcpSectionHeading.length + mcpSectionFooter.length + 2 + (notes ? notes.length + 1 : 0);
  const summaryText = summarise ? buildMcpSummary(mcpIndex) : '';
  const mcpSection = summarise
    ? mcpBudget > mcpOverhead + summaryText.length
      ? { text: summaryText, includedCount: mcpToolTotal, omitted: 0, brief: false }
      : { text: '', includedCount: 0, omitted: 0, brief: false }
    : mcpBudget > mcpOverhead
      ? buildMcpCatalog(listIndex, mcpBudget - mcpOverhead)
      : { text: '', includedCount: 0, omitted: 0, brief: false };
  const mcpEnabled = mcpSection.includedCount > 0;
  const otherSummary = restIndex && hasMcpTools(restIndex) ? buildMcpSummary(restIndex) : '';
  const otherRoom = mcpBudget - mcpOverhead - mcpSection.text.length - restHeading.length - 2;
  const otherSection = mcpEnabled && otherSummary && otherRoom >= otherSummary.length
    ? [restHeading, otherSummary]
    : [];
  if (otherSummary && otherSection.length === 0) {
    sendLog(`⚠️ [Agent] ${restIndex?.handles.length ?? 0} other connector(s) left out — ${providerLabel}'s input limit fits only the named one(s)`);
  }
  if (summarise && mcpEnabled) {
    sendLog(`🗂️ [Agent] ${mcpIndex.handles.length} connector(s) summarised — ${mcpToolTotal} tool(s) behind "${AGENT_HELP_TOOL}"`);
  }
  if (mcpCandidate && !mcpEnabled) {
    const total = mcpIndex.handles.reduce((sum, server) => sum + server.tools.length, 0);
    sendLog(`⚠️ [Agent] ${total} MCP tool(s) hidden — ${providerLabel}'s input limit leaves no room for the catalog`);
  } else if (mcpEnabled && mcpSection.omitted > 0) {
    sendLog(`⚠️ [Agent] ${mcpSection.omitted} MCP tool(s) omitted — ${providerLabel}'s input limit fits only ${mcpSection.includedCount}`);
  }
  if (!mcpEnabled && declared) throw new AgentScopeError('no-room');
  const catalogForPrompt = mcpEnabled
    ? [
        catalog,
        '',
        mcpSectionHeading,
        mcpSection.text,
        ...(mcpSection.brief ? [mcpSectionFooter] : []),
        ...otherSection,
        ...(notes ? [notes] : []),
      ].join('\n')
    : catalog;
  const scratchSlots = lean ? Number.POSITIVE_INFINITY : mcpEnabled ? SCRATCH_IN_PROMPT_MCP_CAPPED : SCRATCH_IN_PROMPT;
  const delegateBatch = lean && toolScope.delegate === true ? delegateBatchLimit(providerUrl) : MAX_BATCH_CALLS;
  const parseDecision = (allowAsk: AskGate, json: unknown): Validation<AgentDecision> => {
    const obj = json && typeof json === 'object' && !Array.isArray(json) ? json as Record<string, unknown> : null;
    if (batchGrammar && obj?.action === 'call_tools') {
      return validateBatchAction(obj, {
        scope: toolScope, mcpIndex: mcpEnabled ? mcpIndex : null, delegateBatch, ...(options.unattended ? { unattended: true } : {}),
      });
    }
    if (mcpEnabled && obj?.action === 'call_mcp') return validateMcpAction(obj, mcpIndex);
    const checked = validateAgentAction(json, allowAsk, toolScope, [...deliverables.keys()], batchGrammar);
    if (checked.ok || !mcpEnabled || obj?.action !== 'call_tool') return checked;
    const rerouted = connectorCallFor(mcpIndex, obj);
    const asMcp = rerouted ? validateMcpAction(rerouted, mcpIndex) : undefined;
    if (asMcp?.ok) {
      sendLog(`🧭 [Agent] "${String(obj.tool)}" written as a built-in tool: taken as the connector call ${asMcp.value.server}:${asMcp.value.name}`);
      return asMcp;
    }
    const hint = connectorNamedAsTool(mcpIndex, obj.tool);
    return hint ? { ok: false, error: hint } : checked;
  };
  let intentReasked = false;
  const changesCanRun = !options.unattended || options.connectorApproval !== undefined;
  const missesIntent = (decision: AgentDecision): boolean => changeTools && changesCanRun && intentOpen && !intentReasked
    && intent === null && decision.intent === undefined && plan.steps.length === 0 && scratch.length === 0
    && (decision.action === 'call_mcp' || decision.action === 'call_tools');
  let unseenFileAsked = isByokTargetUrl(providerUrl);
  let memoryEchoAsked = false;
  const unseenFinishFile = (decision: AgentDecision): string | undefined => {
    if (unseenFileAsked || decision.action !== 'finish') return undefined;
    const evidence = [goal, history, ...scratch.flatMap((entry) => [JSON.stringify(entry.config), entry.observation])];
    return unseenFileInAnswer(`${decision.title ?? ''}\n${decision.content}`, evidence);
  };
  const validateDecision = (allowAsk: AskGate) => (json: unknown): Validation<AgentDecision> => {
    const parsed = parseDecision(allowAsk, json);
    const unseen = parsed.ok && parsed.value ? unseenFinishFile(parsed.value) : undefined;
    if (unseen !== undefined && parsed.ok) {
      unseenFileAsked = true;
      return { ok: false, error: unseenFileError(unseen), otherwise: parsed.value };
    }
    if (parsed.ok && parsed.value?.action === 'finish' && !memoryEchoAsked && isOnlyMemoryEntries(parsed.value.content ?? '')) {
      memoryEchoAsked = true;
      return { ok: false, error: MEMORY_ECHO_ERROR, otherwise: parsed.value };
    }
    if (!parsed.ok || !parsed.value || !missesIntent(parsed.value)) return parsed;
    intentReasked = true;
    return { ok: false, error: 'This first action must also include "intent": {"change": [...], "content": ...}, as the rules say.', otherwise: parsed.value };
  };

  const reasoningTimeoutMs = deps.getResponseTimeoutMs?.() ?? DEFAULT_REASONING_TIMEOUT_MS;
  const budgetMs = Math.max(MIN_TURN_BUDGET_MS, options.totalBudgetMs ?? DEFAULT_TOTAL_BUDGET_MS);
  const startedAt = Date.now();
  let pausedMs = 0;
  const remainingMs = (): number => budgetMs - (Date.now() - startedAt - pausedMs);
  const askUser = async (request: AgentConfirmRequest): Promise<boolean> => {
    if (!options.onConfirm) return false;
    options.onTrace?.({ kind: 'stage', turn: activeStep, label: 'confirming' });
    const at = Date.now();
    try {
      return await options.onConfirm(request);
    } finally {
      pausedMs = Math.min(MAX_CONFIRM_REFUND_MS, pausedMs + (Date.now() - at));
      options.onTrace?.({ kind: 'answered', turn: activeStep });
    }
  };
  const scratch: ScratchEntry[] = (options.resumeFrom ?? []).map((entry) => ({
    thought: entry.thought,
    tool: entry.tool,
    config: entry.config,
    observation: entry.observation,
  }));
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
  const signatures = new Map<string, number>();
  const readsBeforeChange = new Set<string>();
  (options.resumeFrom ?? []).forEach((entry, index) => {
    if (entry.status === 'ok') signatures.set(callSignature(entry.tool, entry.config), index + 1);
  });
  for (const entry of options.resumeFrom ?? []) {
    if (entry.status !== 'ok' || entry.tool === AGENT_ASK_TOOL || entry.tool === AGENT_NOTE_TOOL) continue;
    ledger.addObservation(`${JSON.stringify(entry.config)}\n${entry.observation}`);
    if (!entry.tool.startsWith('mcp:') && !WRITE_TOOLS.has(entry.tool as SkillType)) {
      readsBeforeChange.add(callSignature(entry.tool, entry.config));
    }
    const handle = entry.tool.startsWith('mcp:') ? mcpIndex.byHandle.get(entry.config.server ?? '') : undefined;
    const tool = handle?.tools.find((candidate) => candidate.name === entry.tool.slice('mcp:'.length));
    if (!handle || !tool) continue;
    try {
      const args = JSON.parse(entry.config.arguments ?? '{}') as Record<string, unknown>;
      const contract = resolveToolContract(handle.serverId, tool);
      ledger.add(contract.extractFacts?.(args, entry.observation) ?? []);
      if (contract.risk(args) === 'read') readsBeforeChange.add(callSignature(entry.tool, entry.config));
    } catch {
    }
  }
  const deliverables = new Map<number, string>();
  let activeStep = 0;
  let intent: GoalIntent | null = options.intent ?? null;
  let intentOpen = true;
  const gate = { blocked: 0, autoContext: 0 };

  const subagentCapMs = lean ? SUBAGENT_BUDGET_MS_BYOK : SUBAGENT_BUDGET_MS;
  let subagentBudgetMs = subagentCapMs;

  const subagentSteps = new Map<number, AgentSubagentStep[]>();
  const serversWorkedWith = new Set<string>();
  for (const entry of options.resumeFrom ?? []) {
    const server = entry.status === 'ok' ? connectorWorkedWith(mcpIndex, entry.tool, entry.config) : undefined;
    if (server) serversWorkedWith.add(server);
  }

  const forwardSubagentEvent = (event: AgentTraceEvent, step: number, view: SubagentView): void => {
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
    const steps = subagentSteps.get(step) ?? [];
    if (event.kind === 'observation') {
      researching.delete(event.turn);
      const at = subagentAt.get(event.turn);
      if (at === undefined || !steps[at]) return;
      if (event.status === 'ok') {
        const { tool, param } = steps[at];
        view.read.push(`${tool}${param ? ` (${param})` : ''}: ${event.preview.replace(/\s+/g, ' ').trim()}`);
      }
      const settled: AgentSubagentStep = { ...steps[at], status: event.status, ...(event.notRun ? { notRun: event.notRun } : {}) };
      subagentSteps.set(step, steps.map((existing, index) => (index === at ? settled : existing)));
      options.onTrace?.({ kind: 'subagent', turn: step, step: shownSubagentStep(settled), subagentStep: event.turn });
      return;
    }
    if (event.kind !== 'tool') return;
    used.push(event.tool);
    const param = stepParam(event.tool, event.config);
    const subagentStep: AgentSubagentStep = { tool: event.tool, ...(param ? { param } : {}), ...(event.doing ? { doing: event.doing } : {}) };
    subagentAt.set(event.turn, steps.length);
    subagentSteps.set(step, [...steps, { ...subagentStep, callKey: callKey(event.tool, event.config) }]);
    options.onTrace?.({ kind: 'subagent', turn: step, step: subagentStep, subagentStep: event.turn });
  };

  const runSubagent = async (task: string, step: number): Promise<BuiltinOutcome> => {
    const view: SubagentView = { used: [], at: new Map(), researching: new Set(), read: [] };
    const leadServers = [...serversWorkedWith];
    const { used } = view;
    const failed = (why: string): BuiltinOutcome => {
      sendLog(`❌ [Agent] subagent s${step} failed after ${used.length} call(s): ${why}`);
      return { observation: `ERROR: The subagent failed: ${why}${subagentReadSummary(view.read)}`, status: 'error' };
    };
    try {
      const { result: subagent, usage } = await measureTokens(() => withLogTag(`s${step}`, () => runAgent(task, providerUrl, deps, {
        readOnly: true,
        ...(lean ? { stepBudget: { initial: SUBAGENT_MAX_TURNS, cap: SUBAGENT_MAX_TURNS_BYOK } } : { maxTurns: SUBAGENT_MAX_TURNS }),
        totalBudgetMs: Math.max(MIN_TURN_BUDGET_MS, Math.min(remainingMs(), subagentBudgetMs)),
        toolScope: baseScope,
        ...(options.ownFiles ? { ownFiles: options.ownFiles } : {}),
        ...(readAnywhere ? { readAnywhere: true } : {}),
        ...(scopedIds ? { mcpServerIds: scopedIds } : {}),
        ...(noConnectors ? { noConnectors } : {}),
        ...(allowedIds ? { allowedMcpServerIds: allowedIds } : {}),
        ...(deniedIds ? { deniedMcpServerIds: deniedIds } : {}),
        ...(leadServers.length > 0 ? { leadMcpServerIds: leadServers } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
        ...(answerLanguage ? { doingLanguage: answerLanguage } : {}),
        ...(options.rejectLatinDoing ? { rejectLatinDoing: true } : {}),
        ...(toolScope.agentSkills && skillsOffered.length > 0 ? { subagentSkills: skillsOffered } : {}),
        legalEvidence,
        addresses,
        ...(options.skillDirOf ? { skillDirOf: options.skillDirOf } : {}),
        ...(contextTokens !== undefined ? { contextTokens } : {}),
        ...(lean ? { treeTokens: spentTokens } : {}),
        onTrace: (event) => forwardSubagentEvent(event, step, view),
      })));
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
  };

  const asker: SearchAsker | undefined = readOnly
    ? undefined
    : { words: runWords, history, ...(answerLanguage ? { uiLanguage: true } : {}) };
  const builtinCtx: BuiltinDeps = {
    deps,
    providerUrl,
    assessed: null,
    remainingMs,
    onStage: (label, detail) => options.onTrace?.({
      kind: 'stage', turn: activeStep, label, ...(detail ? { detail } : {}),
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
    ...(toolScope.delegate ? { runSubagent } : {}),
    ...(toolScope.pictures && options.drawImage ? { drawImage: options.drawImage } : {}),
    ...(scopeHasImageSearch(toolScope) && options.searchImages ? { searchImages: options.searchImages } : {}),
    ...(toolScope.documents && options.exportFile ? { exportFile: options.exportFile } : {}),
    ...(toolScope.knowledge?.length ? { knowledge: toolScope.knowledge } : {}),
    legal: legalEvidence,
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
    ...(!hasFileRead || readAnywhere
      ? { callAccess: () => ({ ...(hasFileRead ? {} : { localFiles: false, ownFiles: options.ownFiles?.() ?? [] }), ...(readAnywhere ? { readAnywhere: true } : {}) }) }
      : {}),
    ...(baseScope.documents === true ? {} : { deliversFiles: false }),
    ...(officeServer ? { officeServer } : {}),
    ...(options.onTrace ? { onTrace: options.onTrace } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  };

  let lastRawDecision = '';
  let staleReads = 0;
  let rebuiltForCap = false;
  let rebuildAfterStepDown = false;
  let budgetSettled = false;

  let toolCalls = scratch.length;
  let helpCalls = 0;
  let skillReads = 0;
  let consecutiveErrors = 0;
  let invalidTurns = 0;
  let observationCut = false;
  let deltaObservationCut = false;
  let heldFinish: { title: string; content: string; missing: string; steps: number; progress: number; pending: boolean } | null = null;
  let holds = 0;
  let progressSteps = 0;
  const resumedGathered = (options.resumeFrom ?? []).filter((entry) => entry.status === 'ok' && !isHelpTool(entry.tool)).length;
  let idleTurns = 0;
  let stoppedIdle = false;
  const noProgress = (at: number, lastTurn: boolean, why: string): boolean => {
    idleTurns += 1;
    if (idleTurns < MAX_IDLE_TURNS || lastTurn || scratch.length === 0) return false;
    stoppedIdle = true;
    sendLog(`🛑 [Agent] turn ${at}: ${idleTurns} turns in a row without progress (${why}) — answering from what it has`);
    return true;
  };
  const workingTools = new Set<string>();
  const plan: AgentPlan = emptyPlan();
  if (options.resumePlan) applyPlanUpdate(plan, options.resumePlan.steps, options.resumePlan.done, planCap);
  let reestimateOffered = false;
  let reestimateUsed = false;
  const session = lean
    ? createProviderSession(undefined, true, await runImages(providerUrl, options))
    : createProviderSession(options.attachments);
  if (options.queueWaitIsFree) session.onQueued = (ms) => { pausedMs += ms; };
  const nativeSwitch = lean ? nativeToolsFor(providerUrl) : null;
  let nativeMode = nativeSwitch?.on === true;
  if (nativeSwitch) {
    sendLog(nativeSwitch.on
      ? `🔧 [Agent] native tool calling: ${nativeSwitch.dialect}`
      : `🔧 [Agent] native tool calling: off (${nativeSwitch.reason})`);
  }
  const functionSpecs = nativeMode
    ? agentFunctionSpecs({ mcp: mcpEnabled, ask: askable && mayAsk, deliver: toolScope.skills.some(isDeliverableSkill), memory: hasMemorySection(userMemory) })
    : [];
  let rebuildForEnvelope = false;
  let ruleState: DeltaRuleState | null = null;
  let budgetWarned = false;
  const scopeTokens = AsyncResource.bind((): number | null => {
    if (!lean) return null;
    const spent = currentScopeTokens();
    return spent ? spent.input + spent.output : null;
  });
  const spentTokens = (): number | null => (lean ? (options.treeTokens?.() ?? scopeTokens()) : null);
  const subagentBaseline = readOnly && lean && !options.treeTokens ? scopeTokens() : null;
  const ownShare = (total: number): number | null => {
    if (!readOnly || !lean) return null;
    if (options.treeTokens) return scopeTokens();
    return subagentBaseline === null ? null : total - subagentBaseline;
  };
  const overTokenBudget = (): boolean => {
    const total = spentTokens();
    if (total === null) return false;
    const own = ownShare(total);
    const overOwn = own !== null && own >= byok.subagentTokenBudget;
    if (total < byok.tokenBudget && !overOwn) return false;
    if (!budgetWarned) {
      budgetWarned = true;
      sendLog(total < byok.tokenBudget
        ? `⚠️ /agent subagent reached its ${byok.subagentTokenBudget} token share (${own} spent) — answering with what it has`
        : `⚠️ /agent reached its ${byok.tokenBudget} token budget (${total} spent) — answering with what it has`);
    }
    return true;
  };
  const overTokenCeiling = (): boolean => {
    const total = spentTokens();
    return total !== null && total >= byok.tokenCeiling;
  };

  const writes: AgentWriteOutcome = { ...NO_WRITES };
  let lastBatchSize = 1;
  let unsaidNotes: string[] = [];
  let answerSetAside = false;
  const fileUserNote = (text: string, turn: number): void => {
    const step = scratch.length + 1;
    scratch.push({ thought: '', tool: AGENT_NOTE_TOOL, config: {}, observation: text });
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
  const userWords = [trimmedGoal, ...asked.map((entry) => entry.observation)].join('\n');
  let turnsUsed = resumedTurns;
  const legalActive = (): boolean => !readOnly
    && (builtinCtx.skills?.loaded.includes(LEGAL_ADVISOR_SKILL) === true || legalEvidence.items.length > 0);
  const answered = (title: string, answer: string, turns: number, completion: AgentCompletion): AgentRunResult => {
    const legal = legalActive();
    if (legal) answer = legalReply(answer, legalEvidence, userWords, (n) => citations.get(n) !== undefined);
    if (completion.status === 'partial') {
      sendLog(`🏁 [Agent] answered as partial (${completion.reason})${completion.missing ? ` — missing: ${completion.missing}` : ''}`);
    }
    const { text, sources } = relinkCitations(answer, citations);
    const shown = sources.length || !legal ? sources : legalSourcesRead(legalEvidence);
    return { kind: 'answer', title, answer: text, sources: shown, toolCalls, turns, writes, completion, ...evidenceOut() };
  };

  const settleBookkeeping = (result: { write?: boolean; landed?: boolean; transientBlock?: boolean }, signature: string): void => {
    if (result.write) {
      writes.attempted += 1;
      if (result.landed) writes.succeeded += 1;
    }
    if (result.transientBlock) signatures.delete(signature);
    if (!result.write) readsBeforeChange.add(signature);
    if (result.landed) {
      for (const read of readsBeforeChange) signatures.delete(read);
      readsBeforeChange.clear();
    }
  };

  const runApproved = async (
    call: AgentAction | McpAction,
    approvedInChat: boolean,
    execute?: () => Promise<{ observation: string; status: 'ok' | 'error'; write: boolean; landed: boolean }>,
  ): Promise<void> => {
    const step = scratch.length + 1;
    activeStep = step;
    const { label, config } = planCall(call, providerUrl, researchDepth());
    noteDepth(config);
    const signature = callSignature(label, config);
    const startedAt = Date.now();
    const doing = options.resumeFrom?.at(-1)?.doing;
    const titled = doing ? { doing } : {};
    toolCalls++;
    const serverName = call.action === 'call_mcp' ? findMcpServer(mcpIndex, call.server)?.serverName : undefined;
    options.onProgress?.(toolProgress(label, config, serverName));
    options.onTrace?.({ kind: 'tool', turn: step, tool: label, config, ...titled });
    sendLog(`🤖 [Agent] running the approved ${label} ${maskSecrets(JSON.stringify(config), false)}`);
    const approvedCtx: CallContext = approvedInChat
      ? { ...callCtx, deferShell: undefined, deferChanges: false, askUser: async () => true }
      : callCtx;
    const result = execute ? await execute() : await runCall(approvedCtx, call, config, step, signature);
    if (result.status === 'ok') signatures.set(signature, step);
    settleBookkeeping(result, signature);
    options.onTrace?.({ kind: 'observation', turn: step, tool: label, status: result.status, preview: truncate(result.observation, 200) });
    const stored = truncate(result.observation, observationLimit);
    const forDelta = truncate(result.observation, deltaObservationLimit);
    scratch.push({ thought: '', tool: label, config, observation: stored, ...(forDelta === stored ? {} : { deltaObservation: forDelta }) });
    options.onTurn?.({
      index: step,
      turn: resumedTurns,
      thought: '',
      ...titled,
      tool: label,
      config,
      callKey: callKey(label, config),
      observation: stored,
      status: result.status,
      at: new Date(startedAt).toISOString(),
      toolMs: Date.now() - startedAt,
    });
  };

  const grantAlwaysAllow = async (config: Record<string, string>): Promise<void> => {
    if (!options.onShellAlwaysAllow || !callCtx.trustedShell) {
      sendLog('🔒 [Agent] "always allow" was picked, but this chat may no longer grant it — running the command once');
      return;
    }
    const trust = await shellTrustFor(config.command ?? '', shellInterpreter(config), shellTrustContext(callCtx));
    if (!trust || trust.keys.length === 0) {
      sendLog(`🔒 [Agent] "always allow" was picked, but ${trust?.oneTimeAction ? `"${trust.oneTimeAction}" is asked every time` : 'the command can no longer be vouched for'} — running it once`);
      return;
    }
    options.onShellAlwaysAllow(trust.keys);
  };

  const lastResumed = scratch[scratch.length - 1];
  const pendingShell = lastResumed?.observation ? shellApprovalOf(lastResumed) : null;
  const pendingChange = lastResumed?.observation ? connectorApprovalOf(lastResumed) : null;
  const flowAnswered = Boolean(lastResumed?.observation) && lastResumed !== undefined && isFlowApproval(lastResumed);
  if (lastResumed && flowAnswered) {
    const pending = isPendingFlow(options.pendingFlow) ? options.pendingFlow : null;
    options.onPendingFlow?.(undefined);
    if (!isShellApproved(lastResumed)) {
      sendLog('🔒 [Agent] the user did not approve saving the flow');
      lastResumed.observation = declinedFlowObservation(lastResumed.observation);
    } else if (!pending || !options.flowApproval || !scopeHasFlowTools(toolScope)) {
      sendLog('🔒 [Agent] an approved flow was not saved: this run may no longer save flows from the chat');
      lastResumed.observation = `${lastResumed.observation}\n${FLOW_SAVE_NO_LONGER_ALLOWED}`;
    } else {
      const tool = pending.mode === 'build' ? 'build_flow' : 'edit_flow';
      await runApproved({ thought: '', action: 'call_tool', tool, config: { flow: pending.flow.name } }, true, async () => {
        const saved = await commitHeldFlow(pending, builtinCtx);
        return { ...saved, write: true, landed: saved.status === 'ok' };
      });
    }
  } else if (lastResumed && pendingShell) {
    const always = isShellAlwaysApproved(lastResumed);
    if (!always && !isShellApproved(lastResumed)) {
      sendLog('🔒 [Agent] the user did not approve the shell command');
      lastResumed.observation = declinedShellObservation(lastResumed.observation);
    } else if (!toolScope.skills.includes('shell')) {
      sendLog('🔒 [Agent] an approved shell command did not run: shell is no longer in this run\'s scope');
      lastResumed.observation = `${lastResumed.observation}\n${SHELL_NO_LONGER_ALLOWED}`;
    } else {
      const config = { command: pendingShell.command, ...(pendingShell.shell ? { shell: pendingShell.shell } : {}) };
      if (always) await grantAlwaysAllow(config);
      await runApproved({ thought: '', action: 'call_tool', tool: 'shell', config }, options.shellApproval !== undefined);
    }
  } else if (lastResumed && pendingChange) {
    const handle = mcpIndex.handles.find((server) => server.serverId === pendingChange.serverId);
    if (!isShellApproved(lastResumed)) {
      sendLog('🔒 [Agent] the user did not approve the connector change');
      lastResumed.observation = declinedConnectorObservation(lastResumed.observation);
    } else if (
      !mcpRegistry || !handle?.tools.some((tool) => tool.name === pendingChange.name)
      || (options.connectorApprovalServers !== undefined && !options.connectorApprovalServers.includes(pendingChange.serverId))
    ) {
      sendLog('🔒 [Agent] an approved connector change was not made: the connector is no longer in this run\'s reach');
      lastResumed.observation = `${lastResumed.observation}\n${CONNECTOR_CHANGE_NO_LONGER_ALLOWED}`;
    } else {
      await runApproved(
        { thought: '', action: 'call_mcp', server: handle.handle, name: pendingChange.name, arguments: pendingChange.arguments },
        options.connectorApproval !== undefined,
      );
    }
  }

  for (let turn = resumedTurns + 1; turn <= maxTurns; turn++) {
    if (options.signal?.aborted) throw new FlowAbortError();
    if (remainingMs() <= 0) break;
    const taken = options.userNotes?.take() ?? [];
    for (const note of taken) fileUserNote(note, turn);
    let stepsBeforeNotes = scratch.length;
    while (stepsBeforeNotes > 0 && scratch[stepsBeforeNotes - 1].tool === AGENT_NOTE_TOOL) stepsBeforeNotes--;
    const notesNow = [...unsaidNotes, ...taken];
    const asideNow: boolean = answerSetAside;
    unsaidNotes = [];
    answerSetAside = false;
    const nextStep = scratch.length + 1;
    activeStep = nextStep;
    if (scratch.length > 0 && overTokenCeiling()) break;

    const mustFinish = turn === maxTurns || remainingMs() < MIN_TURN_BUDGET_MS || overTokenBudget();
    const askBudget = !mustFinish && mayAsk
      && scratch.filter(isModelQuestion).length < MAX_ASKS_PER_RUN;
    const canAsk = askBudget && askable;
    const askGate: AskGate = canAsk || (askBudget ? 'no_request' : false);
    const turnTimeoutMs = Math.max(10_000, Math.min(reasoningTimeoutMs, remainingMs()));
    const held: HeldFinish | undefined = heldFinish?.pending && !mustFinish
      ? {
        missing: heldFinish.missing,
        stepsLeft: maxTurns - turn + 1,
        ...(summarise && mcpEnabled ? { connectorHelp: true } : {}),
        ...(workingTools.size > 0 ? { workingTools: [...workingTools] } : {}),
      }
      : undefined;
    if (lean && pinnedMaxTurns === undefined && !reestimateUsed && !mustFinish && maxTurns < stepCap
      && maxTurns - turn + 1 <= REESTIMATE_WITHIN && plan.steps.length > 0 && !planComplete(plan)) {
      reestimateOffered = true;
    }
    const reestimate = reestimateOffered && !reestimateUsed && !mustFinish
      ? reestimateNotice(maxTurns - turn + 1, turn - 1, stepCap)
      : '';
    const turnOptions: TurnPromptOptions = {
      goal: promptGoal,
      catalog: catalogForPrompt,
      builtinCatalogLength: catalog.length,
      scratch,
      mustFinish,
      lean,
      mcpGrammar: mcpEnabled,
      scratchSlots,
      stalled: consecutiveErrors >= STALL_THRESHOLD || invalidTurns > 0,
      offload: observationCut && toolScope.delegate === true,
      allowAsk: canAsk,
      ...(lean && askable && mayAsk && !canAsk && !mustFinish ? { askSpent: true } : {}),
      changeRules: mcpEnabled && changeTools,
      runtimeContext: changeTools ? renderRuntimeContext(ledger, RUNTIME_CONTEXT_MAX) : '',
      earlierActions,
      writesAllFailed: writesAllFailed(writes),
      userDataSources: mcpEnabled && userDataSources,
      plan,
      deliverable: [...deliverables.keys()],
      userMemory,
      ...(currentRecap ? { currentRecap } : {}),
      ...(readOnlyConnectors.length > 0 ? { readOnlyConnectors } : {}),
      batchGrammar,
      delegate: toolScope.delegate === true,
      ...(delegateBatch > MAX_BATCH_CALLS ? { delegateBatch } : {}),
      ...(reestimate ? { reestimate } : {}),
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
      ...(nativeMode ? { nativeTools: true } : {}),
    };
    const capAtBuild = promptCapFor(providerUrl);
    const buildTurn = (h: string): string => buildTurnPrompt({ ...turnOptions, history: h });
    const turnHistory = historyThatFits(buildTurn, history, providerUrl);
    const fresh = asideNow ? 0 : Math.min(lastBatchSize, stepsBeforeNotes);
    const previous = scratch.slice(stepsBeforeNotes - fresh, stepsBeforeNotes);
    const scratchCeiling = lean
      ? Math.min(byok.scratchTotal, Math.max(byok.rebuild, scratchRebuildCost(scratch, previous.length)))
      : SCRATCH_TOTAL_BUDGET;
    const scratchFit = scratchFitFor(
      providerUrl,
      buildTurnPrompt({ ...turnOptions, scratch: [], history: turnHistory }),
      scratchCeiling,
    );
    let promptOptions: TurnPromptOptions = { ...turnOptions, history: turnHistory, scratchFit };
    let basePrompt = buildTurnPrompt(promptOptions);
    const rulesNow: DeltaRuleState = {
      deliverable: [...deliverables.keys()],
      offload: deltaObservationCut && toolScope.delegate === true && !mustFinish && !planComplete(plan),
      runtimeContext: turnOptions.runtimeContext ?? '',
      planned: plan.steps.length > 0,
      reestimate: reestimateOffered ? reestimate || ruleState?.reestimate || 'offered' : '',
    };
    const notices = ruleState ? deltaRuleNotices(rulesNow, ruleState, nativeMode) : [];
    const ruleStateBefore: DeltaRuleState | null = ruleState;
    ruleState = rulesNow;
    const said = notesNow.length > 0 ? userNotesBlock(notesNow, asideNow) : '';
    const heldParts = held ? buildHeldDeltaParts(held, plan, writesAllFailed(writes), hooks, notices, nativeMode) : undefined;
    const deltaParts = heldParts
      ? said ? { ...heldParts, tail: `${heldParts.tail}\n\n${said}` } : heldParts
      : previous.length > 0 || said
        ? buildDeltaParts(previous, stepsBeforeNotes, mustFinish, turnOptions.stalled, plan, writesAllFailed(writes), providerUrl, hooks, notices, nativeMode, said)
        : undefined;
    const transcript = session.transcript;
    const awaiting = nativeMode && transcript ? awaitingCalls(transcript) : [];
    const heldUnsaid = !held && heldFinish?.pending === true && awaiting.length === 1 && awaiting[0].name === 'finish';
    const callResults = deltaParts && awaiting.length > 0
      ? asideNow ? awaiting.map((call) => ({ id: call.id, content: ANSWER_SET_ASIDE, isError: true }))
        : heldUnsaid ? heldFinishNotAccepted(awaiting[0]) : resultsForCalls(awaiting, deltaParts)
      : null;
    const unanswerable = awaiting.length > 0 && callResults === null;
    let toolResults: readonly ByokToolResult[] = callResults ?? [];
    let sessionPrompt: string | undefined = deltaParts && (callResults && !heldUnsaid ? deltaParts.tail : joinDelta(deltaParts));
    if (transcript && (transcript.messages.length === 0 || sessionPrompt === undefined || rebuildAfterStepDown
      || rebuildForEnvelope || unanswerable || transcriptChars(transcript, sessionPrompt, toolResults) > byok.scratchTotal)) {
      rebuildAfterStepDown = false;
      rebuildForEnvelope = false;
      if (transcript.messages.length > 0) {
        sendLog(`🗜️ [Agent] turn ${turn}: conversation rebuilt into one message — ${scratch.length} step(s), older ones condensed`);
      }
      resetByokTranscript(transcript, renderScratch(scratch, scratchSlots, scratchFit.budget, scratchFit.measure).length);
      sessionPrompt = undefined;
      toolResults = [];
      const skillPage = await reloadedSkillPage(builtinCtx.skills, options.signal);
      if (skillPage) {
        promptOptions = { ...promptOptions, skillPage };
        basePrompt = buildTurnPrompt(promptOptions);
      }
    }
    options.onProgress?.({ stage: 'thinking' });
    options.onTrace?.({ kind: 'thinking', turn: nextStep, provider: providerLabel });

    const decisionStartedAt = Date.now();
    const queued = { ms: 0 };
    let decision: AskJsonResult<AgentDecision>;
    try {
      decision = await meterQueueWaits(queued, () => askJson<AgentDecision>({
        basePrompt,
        ...(transcript ? { basePromptHeads: turnPromptHeads(basePrompt, promptOptions) } : {}),
        sessionPrompt,
        session,
        providerUrl,
        deps,
        timeoutMs: turnTimeoutMs,
        validate: validateDecision(askGate),
        noJsonError: isByokTargetUrl(providerUrl) ? undefined : siteMadeFileError,
        implicitFinish: true,
        buildRepair: buildActionRepair({ ...turnOptions, history }, providerUrl),
        transcriptRepair: (error) => buildTranscriptRepair(error, nativeMode),
        ...(nativeMode ? { tools: functionSpecs, toolResults } : {}),
        onReject: (error, attempt, preview) => {
          sendLog(`↻ [Agent] turn ${turn}: response rejected (${error}) — asking again (${attempt}); reply: "${preview}"`);
          options.onTrace?.({ kind: 'stage', turn: nextStep, label: 'repairing' });
        },
        signal: options.signal,
      }));
    } catch (err) {
      if (nativeMode && err instanceof ByokToolsUnsupported) {
        nativeMode = false;
        rebuildForEnvelope = true;
        ruleState = ruleStateBefore;
        sendLog(`🔧 [Agent] turn ${turn}: native tool calling off — ${providerLabel} does not take tool calls; asking again in JSON text`);
        turn--;
        continue;
      }
      if (stepDownWindow(err, `turn ${turn}`)) {
        rebuildAfterStepDown = true;
        ruleState = ruleStateBefore;
        turn--;
        continue;
      }
      if (rebuiltForCap || !geminiCapFellSince(capAtBuild, err)) throw err;
      rebuiltForCap = true;
      ruleState = ruleStateBefore;
      sendLog(`✂️ [Agent] turn ${turn}: ${providerLabel} takes only ${promptCapFor(providerUrl)} characters now — building the turn again`);
      turn--;
      continue;
    }
    const queuedMs = Math.round(queued.ms);
    const modelMs = Math.max(0, Date.now() - decisionStartedAt - queuedMs);

    if (!lean && !heldFinish?.pending && decision.raw && decision.raw === lastRawDecision) {
      staleReads++;
      if (staleReads > Math.max(MAX_STALE_READS, Math.ceil(maxTurns / 4))) {
        throw new AgentRunError(
          'stale_provider',
          'The provider kept returning its previous answer — the conversation could not be advanced',
          providerLabel,
        );
      }
      session.threadUrl = null;
      session.lost = false;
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
      if (scratch.length === 0 && !heldFinish) {
        throw new AgentRunError(
          decision.reason ?? 'invalid_output',
          decision.error ?? 'The agent could not produce a valid action',
        );
      }
      invalidTurns += 1;
      if (noProgress(turn, mustFinish, 'no usable reply')) break;
      if (!mustFinish && scratch.length > 0 && invalidTurns < STALL_THRESHOLD) {
        sendLog(`↻ [Agent] turn ${turn}: no usable reply — going on to the next turn (${invalidTurns} in a row)`);
        ruleState = ruleStateBefore;
        if (held && heldFinish) heldFinish.pending = true;
        unsaidNotes = notesNow;
        answerSetAside = asideNow;
        continue;
      }
      break;
    }
    invalidTurns = 0;

    const action = decision.value;
    const planWasEmpty = plan.steps.length === 0;
    const bornComplete = planWasEmpty && scratch.length === 0;
    applyPlanUpdate(plan, action.plan, bornComplete ? undefined : action.planDone, planCap);
    if (plan.steps.length > 0) {
      options.onTrace?.({ kind: 'plan', steps: [...plan.steps], done: [...plan.done] });
    }
    if (planWasEmpty && plan.steps.length > 0) {
      sendLog(`🗂️ [Agent] plan: ${plan.steps.map((step, i) => `${i + 1}. ${step}`).join(' | ')}`);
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
        const grown = Math.max(planCeilingWithin(plan.steps.length, turnFloor, stepCap), asked);
        if (grown > maxTurns) {
          const why = asked >= grown ? 'self-assessed' : `${plan.steps.length}-step plan`;
          sendLog(`🗂️ [Agent] ${why} — step limit raised ${maxTurns} → ${grown}`);
          maxTurns = grown;
          options.onStepBudget?.(maxTurns);
        }
      }
    } else if (reestimateOffered && !reestimateUsed && !mustFinish && pinnedMaxTurns === undefined) {
      const grown = Math.min(action.stepsNeeded ?? 0, stepCap);
      if (grown > maxTurns) {
        reestimateUsed = true;
        sendLog(`🗂️ [Agent] re-estimated — step limit raised ${maxTurns} → ${grown}`);
        maxTurns = grown;
        options.onStepBudget?.(maxTurns);
      }
    }

    if ((action.action === 'deliver' || action.action === 'finish' || action.action === 'ask_user')
      && setAsideForNotes(turn, mustFinish)) {
      continue;
    }

    if (action.action === 'deliver') {
      const answer = deliverables.get(action.from ?? 0) ?? '';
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
      const canHold = !readOnly && !mustFinish && maxTurns - turn >= 2
        && (heldFinish === null || (holds < MAX_HOLDS_PER_RUN && progressSteps > heldFinish.progress));
      if (action.done === false && canHold && !noProgress(turn, mustFinish, 'the finish said not done')) {
        holds += 1;
        heldFinish = {
          title: action.title ?? '', content: action.content ?? '', missing: action.missing ?? '',
          steps: scratch.length, progress: progressSteps, pending: true,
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
        modelMs,
        ...(queuedMs > 0 ? { queuedMs } : {}),
      });
      options.onTrace?.({ kind: 'question', question, ...(choices ? { choices } : {}) });
      return { kind: 'question', question, ...(choices ? { choices } : {}), toolCalls, turns: turn, ...evidenceOut() };
    }

    const calls: BatchCall[] = action.action === 'call_tools' ? action.calls : [action];
    const skipped = new Map((action.action === 'call_tools' ? action.skipped ?? [] : []).map((item) => [item.index, item]));
    const items: Array<BatchCall | SkippedCall> = [];
    for (let position = 0, next = 0; position < calls.length + skipped.size; position++) {
      items.push(skipped.get(position) ?? calls[next++]);
    }
    const isSkipped = (item: BatchCall | SkippedCall): item is SkippedCall => !('action' in item);
    const batched = items.length > 1;
    const sequential = batched && action.action === 'call_tools' && action.sequential === true;
    const changeCalls = new Set<BatchCall>(action.action === 'call_tools' && action.changes
      ? action.calls.filter((_call, index) => action.changes?.[index] === true)
      : []);
    const firstStep = scratch.length + 1;
    const gatheredBefore = resumedGathered + progressSteps;
    const answerContext = (): ResearchAnswerContext => ({
      batched,
      readOnly,
      prefsReshape: options.prefsReshapeAnswers === true,
      firstCall: gatheredBefore === 0,
      changesSomething: (intent?.change.length ?? 0) > 0,
      planItems: plan.steps.length,
      skillLoaded: (builtinCtx.skills?.loaded.length ?? 0) > 0,
      pageUnread: scratch.some((entry) => entry.observation.startsWith('ERROR') && namesPage(entry.config)),
    });
    let helpRefund = false;
    if (batched) {
      const notRun = skipped.size > 0 ? ` (${skipped.size} not run)` : '';
      sendLog(`🧺 [Agent] turn ${turn}: ${calls.length} calls ${sequential ? 'in order' : 'at once'}${notRun} — ${calls.map((call) => planCall(call, providerUrl, researchDepth()).label).join(', ')}`);
    }

    const skipCall = (item: SkippedCall, step: number, config: Record<string, string> = {}): CallResult => {
      const thought = step === firstStep ? action.thought : '';
      const written = step === firstStep ? action.doing : undefined;
      const titled = written && !(options.rejectLatinDoing && !NON_LATIN_LETTER.test(written)) ? { doing: written } : {};
      const observation = `ERROR: ${item.error}`;
      const notRun = item.overLimit ? { notRun: 'limit' as const } : {};
      options.onTrace?.({ kind: 'tool', turn: step, tool: item.tool, config, ...(thought ? { thought } : {}), ...titled });
      sendLog(`⏭️ [Agent] turn ${turn} · step ${step}: ${item.tool} not run — ${maskSecrets(item.error.replace(/^not run:\s*/, ''), false)}`);
      options.onTrace?.({ kind: 'observation', turn: step, tool: item.tool, status: 'error', preview: truncate(observation, 200), ...notRun });
      return { label: item.tool, config, thought, ...titled, observation, status: 'error', ...notRun, startedAt: Date.now(), ms: 0 };
    };

    const executeCall = async (call: BatchCall, step: number): Promise<CallResult> => {
      const { label: toolLabel, config: recordConfig } = planCall(call, providerUrl, researchDepth());
      noteDepth(recordConfig);
      const signature = callSignature(toolLabel, recordConfig);
      const repeatedAt = signatures.get(signature);
      if (repeatedAt === undefined) signatures.set(signature, step);
      const thought = step === firstStep ? action.thought : '';
      const written = call.doing ?? (step === firstStep ? action.doing : undefined);
      const titled = written && !(options.rejectLatinDoing && !NON_LATIN_LETTER.test(written)) ? { doing: written } : {};
      const startedAt = Date.now();

      toolCalls++;
      const serverName = call.action === 'call_mcp' ? findMcpServer(mcpIndex, call.server)?.serverName : undefined;
      options.onProgress?.(toolProgress(toolLabel, recordConfig, serverName));
      options.onTrace?.({ kind: 'tool', turn: step, tool: toolLabel, config: recordConfig, ...(thought ? { thought } : {}), ...titled });
      sendLog(`🤖 [Agent] turn ${turn}${batched ? ` · step ${step}` : ''}: ${toolLabel} ${maskSecrets(JSON.stringify(recordConfig), false)}`);

      const settle = (observation: string, status: 'ok' | 'error', research?: ResearchProgress): CallResult => {
        options.onTrace?.({ kind: 'observation', turn: step, tool: toolLabel, status, preview: truncate(observation, 200) });
        return {
          label: toolLabel, config: recordConfig, thought, ...titled, observation, status, startedAt, ms: Date.now() - startedAt,
          ...(research ? { research } : {}),
        };
      };

      if (repeatedAt !== undefined) {
        sendLog(`🔁 [Agent] skipped a repeat of ${toolLabel} (identical to step ${repeatedAt})`);
        const earlier = scratch[repeatedAt - 1];
        return settle(repeatObservation(toolLabel, repeatedAt, earlier ? earlier.deltaObservation || earlier.observation : undefined), 'error');
      }
      if (lyricsBarLlm(toolLabel, scratch.map((entry) => entry.tool))) {
        sendLog('🎵 [Agent] llm not run: this run already looked the song up with lyrics_find');
        return settle(LYRICS_LLM_REFUSAL, 'error');
      }
      if (call.action !== 'call_mcp' && isHelpTool(call.tool ?? '')) {
        if (helpCalls >= MAX_HELP_CALLS_PER_RUN) {
          return settle(`ERROR: no "${AGENT_HELP_TOOL}" look-ups left this run (limit ${MAX_HELP_CALLS_PER_RUN}). Act with the tools you already have, or finish.`, 'error');
        }
        helpCalls += 1;
        if (!mustFinish) {
          helpRefund = true;
          toolCalls -= 1;
        }
        const wanted = recordConfig.tool ?? '';
        const help = (mcpEnabled ? describeMcpTool(mcpIndex, wanted) : null)
          ?? (mcpEnabled ? describeMcpServer(mcpIndex, wanted, observationLimit) : null)
          ?? describeToolSpec(wanted, toolScope);
        return settle(help, help.startsWith('ERROR:') ? 'error' : 'ok');
      }

      if (!batched && !mustFinish && call.action === 'call_mcp' && officeServer !== undefined
        && recordConfig.server === officeServer && readsOfficeSkill(recordConfig.arguments)
        && skillReads < MAX_SKILL_READS_PER_RUN) {
        skillReads += 1;
        maxTurns += 1;
        toolCalls -= 1;
      }
      if (!batched || sequential) activeStep = step;
      const outcome = await runCall(researchCallContext(callCtx, toolLabel, recordConfig, answerContext()), call, recordConfig, step, signature);
      if (outcome.deferred) {
        toolCalls--;
        signatures.delete(signature);
        return {
          label: toolLabel, config: recordConfig, thought, ...titled, observation: '', status: 'ok', startedAt, ms: 0, deferred: outcome.deferred,
        };
      }
      settleBookkeeping(outcome, signature);
      return {
        ...settle(outcome.observation, outcome.status, outcome.research),
        ...(outcome.write ? { write: true, landed: outcome.landed } : {}),
        ...(outcome.answer ? { answer: outcome.answer } : {}),
        ...(outcome.partial ? { partial: true } : {}),
        ...(outcome.foreign ? { foreign: true } : {}),
        ...(outcome.unsourced ? { unsourced: true } : {}),
      };
    };

    const resources = items.map((item, index) => (isSkipped(item) ? `skipped:${index}` : batchResource(item, mcpIndex)));
    const llmCalls = resources.filter((resource) => resource === 'llm').length;
    const llmWidth = batched && !sequential && llmCalls > 0 ? llmConcurrency(providerUrl, isDelegateOnly(calls)) : 1;
    subagentBudgetMs = subagentShareMs(remainingMs(), subagentCapMs, llmCalls, llmWidth, MIN_TURN_BUDGET_MS);
    const runInOrder = async (): Promise<CallResult[]> => {
      const done: CallResult[] = [];
      let changeFailed = false;
      for (const [index, item] of items.entries()) {
        const step = firstStep + index;
        if (isSkipped(item)) {
          done.push(skipCall(item, step));
          continue;
        }
        const change = changeCalls.has(item);
        if (change && changeFailed) {
          const { label, config } = planCall(item, providerUrl, researchDepth());
          done.push(skipCall({ index, tool: label, error: 'not run: an earlier change in this batch did not succeed' }, step, config));
          continue;
        }
        const result = await executeCall(item, step);
        done.push(result);
        if (result.deferred) break;
        if (change && (result.status !== 'ok' || (result.write === true && result.landed !== true))) changeFailed = true;
      }
      return done;
    };
    const results = sequential
      ? await runInOrder()
      : batched
        ? await runScheduled(
            resources,
            (resource) => (resource === 'llm' ? llmWidth : 1),
            (index) => {
              const item = items[index];
              return isSkipped(item) ? Promise.resolve(skipCall(item, firstStep + index)) : executeCall(item, firstStep + index);
            },
          )
        : [await executeCall(calls[0], firstStep)];
    if (helpRefund && calls.every((call) => call.action !== 'call_mcp' && isHelpTool(call.tool ?? ''))) maxTurns += 1;

    const fileResults = (filed: readonly CallResult[]): void => {
      filed.forEach((result, index) => {
        const step = firstStep + index;
        const stored = truncate(result.observation, observationLimit);
        const forDelta = truncate(result.observation, deltaObservationLimit);
        if (result.status === 'ok' && isDeliverableSkill(result.label) && result.observation.trim() && !result.foreign) {
          deliverables.set(step, result.answer ?? result.observation);
        }
        const answeredTool = result.status === 'ok' ? connectorToolCalled(result.label, result.config) : undefined;
        if (answeredTool) workingTools.add(answeredTool);
        const openedServer = result.status === 'ok' ? connectorWorkedWith(mcpIndex, result.label, result.config) : undefined;
        if (openedServer) serversWorkedWith.add(openedServer);
        scratch.push({
          thought: result.thought,
          tool: result.label,
          config: result.config,
          observation: stored,
          ...(forDelta === stored ? {} : { deltaObservation: forDelta }),
        });
        const helped = subagentSteps.get(step);
        options.onTurn?.({
          index: step,
          turn,
          thought: result.thought,
          ...(result.doing ? { doing: result.doing } : {}),
          ...(helped ? { subagentSteps: helped } : {}),
          tool: result.label,
          config: result.config,
          callKey: callKey(result.label, result.config),
          observation: stored,
          status: result.status,
          ...(result.notRun ? { notRun: result.notRun } : {}),
          at: new Date(result.startedAt).toISOString(),
          ...(index === 0 ? { modelMs, ...(queuedMs > 0 ? { queuedMs } : {}) } : {}),
          toolMs: result.ms,
          ...(result.research ? { research: result.research } : {}),
        });
      });
    };

    const deferredAt = results.findIndex((result) => result.deferred !== undefined);
    const deferredResult = deferredAt >= 0 ? results[deferredAt] : undefined;
    const deferred = deferredResult?.deferred;
    const approval = deferred?.kind === 'shell'
      ? options.shellApproval && {
        text: options.shellApproval(deferred),
        store: (text: ShellApprovalText) => shellApprovalConfig(text, { command: deferred.command, shell: deferredResult?.config.shell ?? '' }),
        what: `a shell command (${deferred.interpreter})`,
      }
      : deferred?.kind === 'flowSave'
        ? options.flowApproval && {
          text: options.flowApproval.text(deferred),
          store: (text: ShellApprovalText) => {
            options.onPendingFlow?.(deferred.pending);
            return flowApprovalConfig(text);
          },
          what: `saving the flow "${deferred.pending.flow.name}"`,
        }
        : deferred && options.connectorApproval && {
          text: options.connectorApproval(deferred),
          store: (text: ShellApprovalText) => connectorApprovalConfig(text, { serverId: deferred.serverId, name: deferred.toolName, arguments: deferred.args }),
          what: `a change in ${deferred.serverName} (${deferred.toolName})`,
        };
    if (approval && deferredResult) {
      const { text } = approval;
      const config = approval.store(text);
      fileResults(results.slice(0, deferredAt));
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
        ...(deferredAt === 0 ? { modelMs, ...(queuedMs > 0 ? { queuedMs } : {}) } : {}),
      });
      options.onTrace?.({ kind: 'question', question: text.question, choices: [...text.choices] });
      return {
        kind: 'question', question: text.question, choices: [...text.choices], shellApproval: true, toolCalls, turns: turn, ...evidenceOut(),
      };
    }

    consecutiveErrors = results.some((result) => result.status === 'ok') ? 0 : consecutiveErrors + 1;
    observationCut = results.some((result) => result.observation.length > observationLimit);
    deltaObservationCut = results.some((result) => result.observation.length > deltaObservationLimit);
    fileResults(results);
    lastBatchSize = results.length;
    const worked = results.filter((result) => result.status === 'ok' && !isHelpTool(result.label)).length;
    progressSteps += worked;
    if (worked > 0) idleTurns = 0;
    else if (!results.every((result) => isHelpTool(result.label)) && noProgress(turn, mustFinish, 'every call failed')) break;

    const noteWaits = !mustFinish && options.userNotes?.waiting() === true;
    if (!noteWaits && answersAsResearched(results[0], answerContext())) {
      sendLog(`📤 [Agent] research step ${firstStep} answers the goal as written — no rewrite turn`);
      const memoryLines = action.action === 'call_tool' ? action.memory : undefined;
      const answer = results[0].answer ?? '';
      return answered('', memoryLines ? `${answer}\n\n${memoryLines}` : answer, turn, COMPLETE);
    }
  }

  if (heldFinish && scratch.length === heldFinish.steps) {
    sendLog('⏸️ [Agent] nothing new after the held finish — delivering it as written');
    return answered(heldFinish.title, heldFinish.content, turnsUsed, finishCompletion(false, heldFinish.missing || undefined, false));
  }
  if (scratch.length === 0) {
    throw new AgentRunError('step_limit', 'The agent reached the step limit without an answer');
  }
  options.onProgress?.({ stage: 'thinking' });
  options.onTrace?.({ kind: 'synthesizing' });
  const synthTimeoutMs = Math.max(SYNTH_MIN_TIMEOUT_MS, Math.min(reasoningTimeoutMs, remainingMs()));
  if (plan.steps.length > 0 && !planComplete(plan)) {
    sendLog(`🗂️ [Agent] stopped with ${plan.done.length}/${plan.steps.length} plan items done — synthesizing from what it has`);
  }
  const synthesize = (ceiling: number): Promise<FinalAnswer> => synthesizeFinal(
    promptGoal, scratch, providerUrl, deps, synthTimeoutMs, lean, ceiling, scratchSlots, session, history, plan,
    writesAllFailed(writes), renderActionLines(ledger.actions, 8), memoryForAnswer, chat, answerLanguage, readOnly, options.signal,
  );
  let final: FinalAnswer;
  try {
    final = await synthesize(byok.synthScratch);
  } catch (err) {
    const todaySynth = byokBudgets().synthScratch;
    if (!lean || byok.synthScratch <= todaySynth || !isContextOverflowError(err)) throw err;
    sendLog(`📉 [Agent] synthesis did not fit the model's window at ${byok.synthScratch} characters — asking again at ${todaySynth}`);
    final = await synthesize(todaySynth);
  }
  return answered(final.title, final.content, turnsUsed, synthesisCompletion(stoppedIdle ? false : final.done, final.missing));
}
