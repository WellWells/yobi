import type {
  SkillType, AgentChatLine, AgentHelperStep, AgentLinkedPage, AgentPendingFlow, AgentReplyContext, AgentTraceEvent, AgentTurnRecord,
  FlowBuildEvent, FlowDefinition, FlowExecutionResult,
} from '../../../shared/types';
import { AGENT_ASK_TOOL, isByokTargetUrl } from '../../../shared/types';
import { stepParam } from '../../../shared/agentStepLabel';
import { isDeliverableSkill } from '../../../shared/flowSkillSchema';
import type { ResearchProgress } from '../../../shared/researchProgress';
import { asksForDeepResearch, researchDepthFor } from '../../../shared/researchIntent';
import type { ResearchDepth } from '../../../shared/researchIntent';
import type { FlowExecutorDeps } from '../types';
import { FlowAbortError } from '../runtime';
import { sendLog } from '../../helpers';
import { currentScopeTokens } from '../../tokenMeter';
import { askJson, createProviderSession, rejectedReplyPreview } from './structuredLlm';
import type { AskJsonResult, ProviderSession, Validation } from './structuredLlm';
import {
  AGENT_FIELD_DEFAULTS, AGENT_HELP_TOOL, AgentRunError, AgentScopeError, buildToolCatalog, describeToolSpec, FULL_TOOL_SCOPE,
  isHelpTool, OPTS_MARKER, readOnlyScope, scopeHasFlowTools, skillNamedTools, validateAgentAction, validateFinalAnswer,
} from './agentTools';
import type { AgentAction, AgentToolScope, AskGate, FinalAnswer } from './agentTools';
import {
  applyPlanUpdate, buildActionRepair, buildDeltaParts, buildFinishPrompt, buildHeldDeltaParts, buildRepairPrompt,
  buildTranscriptRepair, deltaRuleNotices, finishHooks, joinDelta, renderScratch,
  scratchRebuildCost,
  buildTurnPrompt, emptyPlan, historyThatFits, planComplete, scratchFitFor, SCRATCH_IN_PROMPT,
  SCRATCH_IN_PROMPT_MCP_CAPPED, SCRATCH_TOTAL_BUDGET,
  capGoalForProvider, CHANGE_RULES_EST, INSTRUCTION_EST, leanPromptFor, planStepCap, reestimateNotice,
  selfAssessedStepCap, siteFileRules, turnPromptHeadLength,
  chatSections, fitChatToProvider, fitLinkedPageToProvider, type ChatContext,
} from './agentPrompts';
import { NON_LATIN_LETTER } from './agentDoing';
import { awaitingCalls, resetByokTranscript, transcriptChars } from './byokTranscript';
import { agentFunctionSpecs, heldFinishNotAccepted, nativeToolsFor, resultsForCalls } from './nativeFunctions';
import { ByokToolsUnsupported } from '../../providers/byokCore';
import type { ByokToolResult } from '../../providers/byokCore';
import { measureFor, promptCapFor } from '../../chat/conversationContext';
import type { AgentPlan, DeltaRuleState, HeldFinish, PromptFit, ScratchEntry, TurnPromptOptions } from './agentPrompts';
import { COMPLETE, finishCompletion, synthesisCompletion } from './completion';
import type { AgentCompletion } from '../../../shared/types';
import { agentWorkspaceDir, getAgentFileRoots } from './agentSandbox';
import { maskSecrets } from './secretMask';
import { getProviderLabel } from '../../providers';
import { byokImagesFor } from '../../providers/byokImages';
import { geminiCapFellSince, resendIfGeminiCapFell } from '../../providers/geminiPromptTooLong';
import type { ByokImage } from '../../providers/byokClient';
import { getMcpRegistry } from '../../mcp';
import {
  buildMcpCatalog, buildMcpIndex, buildMcpSummary, describeMcpServer, describeMcpTool, findMcpServer, hasMcpTools, subIndex,
  mcpCatalogBudgetChars, MCP_SCRATCH_RESERVE_SLOTS, mcpScratchReserveChars,
  connectorNamedAsTool, validateMcpAction,
} from './mcpTools';
import type { McpAction } from './mcpTools';
import { connectServersForRun } from './mcpConnectOnUse';
import { NO_WRITES, writesAllFailed } from './writeOutcome';
import { siteMadeFileError, unseenFileError, unseenFileInAnswer } from './siteMadeFile';
import { OFFICE_TOOL_NAME, officeViaConnector, readsOfficeSkill } from '../../office/officeCommand';
import { BUILTIN_OFFICE_SERVER_ID } from '../../../shared/builtinConnectors';
import type { AgentWriteOutcome } from './writeOutcome';
import type { BuiltinDeps, BuiltinOutcome } from './agentBuiltins';
import type { DrawImage } from './agentDrawImage';
import type { ExportFile } from './agentExportFile';
import { SKILLS_CATALOG_BUDGET, SKILLS_CATALOG_BUDGET_BYOK, offeredSkills, renderSkillCatalog, skillsLoadedBefore } from './agentSkillTool';
import { PRICE_SEARCH_BRIEF, PRICE_SKILL } from './agentPrice';
import { listAgentSkills } from '../../agentSkills/skillStore';
import type { AgentSkillEntry } from '../../agentSkills/skillStore';
import type { FlowRef } from '../flowEdit';
import type { RecipientDirectory } from '../../../shared/botRecipients';
import { runCall, shellInterpreter, shellTrustContext } from './agentCall';
import type { AgentConfirmRequest, CallContext, ShellConfirmRequest } from './agentCall';
import { shellTrustFor } from './shellTrust';
import type { TrustKey } from './shellTrust';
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
  batchResource, delegateBatchLimit, helperShareMs, isDelegateOnly, llmConcurrency, MAX_BATCH_CALLS, runScheduled, validateBatchAction,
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

/** What one call left behind, before it is filed as a scratch step. */
interface CallResult {
  label: string;
  config: Record<string, string>;
  /** The model's reasoning, carried by the first call of a batch only — the rest share it. */
  thought: string;
  /** The model's title for this step. Never in the scratch, so no prompt carries it back. */
  doing?: string;
  observation: string;
  status: 'ok' | 'error';
  startedAt: number;
  ms: number;
  research?: ResearchProgress;
  /** A shell command, change or held flow that did not run: it waits for the user's answer (`shellApproval`, `connectorApproval`, `flowApproval`). */
  deferred?: ShellConfirmRequest | McpConfirmRequest | FlowSaveRequest;
  /** The call was a change, and whether it happened (`CallOutcome`). */
  write?: boolean;
  landed?: boolean;
  /** research: the cited answer alone, whether some of its searches were refused, whether it is in another language than the user's, and whether it cites no page (`CallOutcome`). */
  answer?: string;
  partial?: boolean;
  foreign?: boolean;
  unsourced?: boolean;
}

/**
 * The step limit before the model says how many it needs. BYOK starts at twice the browser's: an
 * API key has no prompt cap and pays in tokens, which have their own budget.
 */
const DEFAULT_MAX_TURNS = 8;
const DEFAULT_MAX_TURNS_BYOK = 16;
/** BYOK's one re-estimate opens when this many turns, or fewer, are left. */
const REESTIMATE_WITHIN = 2;

function defaultMaxTurns(lean: boolean): number {
  return lean ? DEFAULT_MAX_TURNS_BYOK : DEFAULT_MAX_TURNS;
}

export interface ResearchAnswerContext {
  batched: boolean;
  readOnly: boolean;
  prefsReshape: boolean;
  /** The run's first tool call: nothing gathered before it needs combining with it. */
  firstCall: boolean;
  /** The goal changes something (a write, a send): the research is a step toward it, not the answer. */
  changesSomething: boolean;
  /** Items in the model's plan; two or more means more work follows. */
  planItems: number;
  /** The run loaded an installed skill: its rules govern the reply, which research never saw. */
  skillLoaded?: boolean;
}

/**
 * A research answer goes to the user as written, without the turn that would only rewrite it.
 * The model asked for it with `answer: "true"`; or — since models rarely say so — it is the run's
 * first call, on a goal that changes nothing and plans at most one item, and the model did not say
 * `"false"`. Never on a goal that changes something, whatever the model wrote (else "look it up,
 * then save it" ends on the research and nothing is saved). Never when the research came
 * back partly blocked, or in another language than the user wrote in, or cites none of the pages
 * it read (the model never gets a turn to search differently), or the user's preferences change how an answer reads: then the model decides.
 * Never once the run has loaded a skill: research is another model call that never sees the
 * skill's rules (no spoilers, figures read from their pages), so the reply is written under them.
 */
export function answersAsResearched(result: CallResult, ctx: ResearchAnswerContext): boolean {
  if (ctx.batched || ctx.readOnly || ctx.prefsReshape || ctx.changesSomething || ctx.skillLoaded) return false;
  if (result.label !== 'research' || result.status !== 'ok') return false;
  if (result.partial === true || result.foreign === true || result.unsourced === true) return false;
  if (!result.answer?.trim()) return false;
  const said = result.config.answer;
  if (said === 'true') return true;
  if (said === 'false') return false;
  return ctx.firstCall && ctx.planItems <= 1;
}
const DEFAULT_REASONING_TIMEOUT_MS = 120_000;
/**
 * Sized so a browser run (~10 s per round trip plus the tool call) can reach the self-assessed
 * step ceiling. A soft bound: `runTool`, the turn timeout and synthesis all floor themselves above
 * it, so the true overrun is this plus one synthesis.
 */
const DEFAULT_TOTAL_BUDGET_MS = 30 * 60_000;
const MIN_TURN_BUDGET_MS = 30_000;
/** Total think-time credited back across a whole run, however many confirmations it shows. */
const MAX_CONFIRM_REFUND_MS = 10 * 60_000;
const BROWSER_OBSERVATION_LIMIT = 3_500;
const BROWSER_DELTA_OBSERVATION_LIMIT = 24_000;

/**
 * How much of a capped prompt has to survive the instructions and the catalog for the run to be
 * worth making: one full observation, so the model decides the next action having actually read
 * what the last tool returned. Below it the catalog drops to tier-1 briefs
 * (`buildToolCatalog(scope, true)`) rather than the evidence being dropped silently.
 */
const MIN_EVIDENCE_ROOM = BROWSER_OBSERVATION_LIMIT;

/** Whether the provider's cap leaves room for the full tool catalog; BYOK always does. */
export function catalogFitsInFull(providerUrl: string, scope: AgentToolScope, extraChars = 0): boolean {
  if (isByokTargetUrl(providerUrl)) return true;
  const room = promptCapFor(providerUrl) - INSTRUCTION_EST - MIN_EVIDENCE_ROOM;
  return buildToolCatalog(scope).length + extraChars <= room;
}
const SYNTH_MIN_TIMEOUT_MS = 45_000;
const STALL_THRESHOLD = 2;
const MAX_STALE_READS = 2;
/** A run that has asked twice and still cannot proceed should say what is missing, not ask a third time. */
const MAX_ASKS_PER_RUN = 2;

/**
 * Whether the run has anything to ask about. A goal with no letter in it (a bare "1") holds no
 * request; a message it replies to or a file sent with it carries one.
 * The conversation does not: a "2" answering a numbered list there is resolved from it with no
 * question needed, and nearly every bot chat has history, so counting it would undo the gate.
 */
export function goalIsAskable(goal: string, options: Pick<AgentRunOptions, 'replyTo' | 'attachments'>): boolean {
  return /\p{L}/u.test(goal) || options.replyTo !== undefined || (options.attachments?.length ?? 0) > 0;
}

const RUNTIME_CONTEXT_MAX = 600;
/** The headings and fences around the two evidence blocks, charged to the budgets that yield to them. */
const EVIDENCE_HEADING_CHARS = 220;
/**
 * Above this many connected tools, an undeclared run is shown its servers instead of its tools:
 * a per-tool listing scales with what is connected, not with what the goal needs, and squeezes the
 * history and observations. A declared run (the user named the server) always gets its tools.
 */
const MCP_SUMMARY_THRESHOLD = 20;
/** Under a declared run's named servers: the rest of what is connected, one line each. */
const OTHER_SERVERS_HEADING = `Also connected (not named; open one with "${AGENT_HELP_TOOL}", then call with "call_mcp"):`;

/**
 * Free `tool_help` look-ups per run: discovery should not cost a step, and the cap stops the
 * model paging through catalogs.
 */
const MAX_HELP_CALLS_PER_RUN = 3;
/** Turns in a row without a step that worked, after which the run answers from what it has. */
const MAX_IDLE_TURNS = 3;

/** "Not done" finishes held back per run; the second only after a step taken since the first. */
const MAX_HOLDS_PER_RUN = 2;

/** `<server>:<tool>` of a connector call's trace label ("mcp:officecli") and config, else undefined. */
export function connectorToolCalled(label: string, config: Record<string, string>): string | undefined {
  if (!label.startsWith('mcp:') || !config.server) return undefined;
  return `${config.server}:${label.slice('mcp:'.length)}`;
}

/** officecli `load_skill` pages a run reads without spending steps (the largest skill is 6 pages). */
const MAX_SKILL_READS_PER_RUN = 8;

/**
 * A helper's steps and time. On a browser provider they are pinned (8 steps, 8 minutes). On BYOK
 * it starts at 8 and may say it needs up to 20,
 * with 12 minutes — always within what the run that delegated has left.
 */
const SUBTASK_MAX_TURNS = 8;
const SUBTASK_MAX_TURNS_BYOK = 20;
const SUBTASK_BUDGET_MS = 8 * 60_000;
const SUBTASK_BUDGET_MS_BYOK = 12 * 60_000;

/** What a `delegate` row keeps of its helper while it runs (`forwardHelperEvent`). */
interface HelperView {
  /** The tools it called, for the findings' "read with" line. */
  used: string[];
  /** The helper's own step number → where that step sits in this `delegate` step's list. */
  at: Map<number, number>;
  /** The helper's research steps still running: only the newest reaches the row. */
  researching: Set<number>;
}

const PLAN_TURN_BASE = 2;
const PLAN_TURNS_PER_STEP = 2;

/**
 * The floor a plan alone earns. A plan is a checklist capped at its tier's item count, not a
 * budget, so it only justifies a modest ceiling; a run that needs more says so through `steps_needed`.
 */
export function planTurnCeiling(steps: number, byok?: boolean): number {
  return planCeilingWithin(steps, defaultMaxTurns(byok === true), selfAssessedStepCap(byok === true));
}

/** `planTurnCeiling` between a run's own floor and cap (a BYOK helper's are 8 and 20). */
function planCeilingWithin(steps: number, floor: number, cap: number): number {
  if (steps <= 0) return floor;
  return Math.min(cap, Math.max(floor, PLAN_TURN_BASE + PLAN_TURNS_PER_STEP * steps));
}

/**
 * What the run is doing, for a progress line. No "step n of max": the max is a ceiling the run
 * rarely reaches, and "2/8" reads as a plan of eight steps. `server` names the connector a
 * connector call goes to; `tool` is then the connector tool's own id, never shown to the user.
 */
export type AgentProgress =
  | { stage: 'thinking' }
  /** `depth`: the depth a research call runs at, which names it (a quick one is a web search). */
  | { stage: 'tool'; tool: string; server?: string; depth?: string }
  /** Connecting the connectors this run uses before its first turn; `server` is their names. */
  | { stage: 'connecting'; server: string };

export interface AgentRunOptions {
  /**
   * The user limited this run to their knowledge bases (`knowledgeOnlyRules`, pre-rendered with the
   * document list): replaces the approach rules. The caller also narrows the scope to `kb_search`.
   */
  knowledgeOnly?: readonly string[];
  onProgress?: (progress: AgentProgress) => void;
  onTrace?: (event: AgentTraceEvent) => void;
  /**
   * The flow build's own phases. Separate from `onTrace` because it is the same stream the Flow
   * Builder panel renders — one component draws it in both places rather than two that drift.
   */
  onFlowBuild?: (event: FlowBuildEvent) => void;
  onTurn?: (turn: AgentTurnRecord) => void;
  resumeFrom?: AgentTurnRecord[];
  resumePlan?: AgentPlan;
  conversationPath?: string;
  /**
   * This run is the desktop's temporary chat, so its history is read from there. Set only by the
   * desktop composer while the mode is on; a Telegram/LINE message or a helper running meanwhile
   * reads its own `conversationPath` (if any) and never the user's private temporary turns.
   */
  temporaryChat?: boolean;
  attachments?: string[];
  signal?: AbortSignal;
  /** A pinned step limit: `steps_needed` never raises it. */
  maxTurns?: number;
  /**
   * A step limit that is not pinned: the run starts at `initial` and `steps_needed` may raise it to
   * `cap`. Absent means the tier's own (`defaultMaxTurns`, `selfAssessedStepCap`); a BYOK helper's.
   */
  stepBudget?: { initial: number; cap: number };
  totalBudgetMs?: number;
  onConfirm?: (request: AgentConfirmRequest) => Promise<boolean>;
  /**
   * The user's always-allowed programs and actions (`CallContext.trustedShell`). An unattended run
   * reads it only when its shell questions are asked in the chat (`shellApproval`): with nobody to
   * ask, it has no grants either.
   */
  trustedShell?: () => readonly TrustKey[];
  /**
   * Adds what the user picked "always allow" for in a chat question (the owner's bot chat). Absent
   * = that answer runs the command once and nothing is saved.
   */
  onShellAlwaysAllow?: (keys: readonly TrustKey[]) => void;
  /**
   * Fired whenever the run's step ceiling changes. Persist it: a resume re-enters `runAgent`
   * from scratch, and without the ceiling a run that self-assessed 30 steps and paused at
   * turn 25 comes back against the default 8 — the loop body never runs and it drops straight
   * into synthesis with whatever the last few observations were.
   */
  onStepBudget?: (maxTurns: number) => void;
  onSaveFlow?: (flow: FlowDefinition) => Promise<FlowDefinition>;
  /** Saves a changed flow over the saved one with the same id — what `edit_flow` writes through. */
  onReplaceFlow?: (flow: FlowDefinition) => Promise<FlowDefinition>;
  /** The saved flows `edit_flow` and `run_flow` choose among. */
  listFlows?: () => readonly FlowDefinition[];
  /** Runs a saved flow once for `run_flow`, the way Run in the editor does. */
  onRunFlow?: (flowId: string) => Promise<FlowExecutionResult>;
  /** Flows earlier runs of this conversation made or changed, oldest first. */
  conversationFlows?: readonly FlowRef[];
  /** The paired chats a bot step can reach; read live when omitted. */
  recipients?: RecipientDirectory;
  /**
   * Set only for a bot admin's run, with the question's words in the user's language: a flow
   * `build_flow` or `edit_flow` finishes is held, the run pauses with this question, and the held
   * flow (`onPendingFlow`, read back as `pendingFlow` on resume) is saved when the answer approves it.
   */
  flowApproval?: { hold: FlowHold; text: (request: FlowSaveRequest) => ShellApprovalText };
  /** The flow held when this run paused, from its run file. Only read with `flowApproval`. */
  pendingFlow?: AgentPendingFlow;
  /** Stores the held flow on the run (undefined clears it once the answer is handled). */
  onPendingFlow?: (pending: AgentPendingFlow | undefined) => void;
  /** Switches on a flow saved from an approved chat question; null when it is gone. */
  onEnableFlow?: (flowId: string) => Promise<FlowDefinition | null>;
  /**
   * Disclose only these MCP servers. This is what a connector command (`/notion`) sets, and what
   * the conversation keeps disclosing afterwards. It is a DISCLOSURE, not a restriction: the run
   * keeps its built-in tools and the prompt says the user named these servers, so the model can
   * judge whether one of them actually fits the request.
   *
   * Never pass an empty array — it filters every server out and, with built-in tools still in
   * scope, produces a silent zero-connector run instead of an error. Pass undefined instead.
   */
  mcpServerIds?: readonly string[];
  /**
   * A RESTRICTION, unlike `mcpServerIds`: this run reaches no MCP server at all — no catalog, no
   * `call_mcp`, and the same for any helper it delegates to. Decided by the caller (a bot requester
   * who is not the user's own account in a private chat), never by the model.
   */
  noConnectors?: boolean;
  /**
   * A RESTRICTION too: only these MCP servers exist for this run (and any helper it delegates to).
   * Unlike `mcpServerIds` it declares nothing — the catalog stays the undeclared one and a server
   * that is not connected is simply absent, not an error. Set by the caller from a bot account's
   * per-connector grants, never by the model. An empty list reaches no server.
   */
  allowedMcpServerIds?: readonly string[];
  /** A RESTRICTION too, the other way round: these MCP servers do not exist for this run or its helpers. */
  deniedMcpServerIds?: readonly string[];
  toolScope?: AgentToolScope;
  /**
   * A delegated helper: read-only tools, no questions, no further delegation. Every change stays
   * with the run the user is watching, behind its gate and its confirmations.
   */
  readOnly?: boolean;
  /** What earlier runs in this conversation read and changed, so this run checks instead of trusting prose. */
  priorEvidence?: EvidenceSnapshot;
  /** The intent a paused run had declared; its first action after resuming may restate it. */
  intent?: GoalIntent;
  onIntent?: (intent: GoalIntent) => void;
  runId?: string;
  /**
   * Nobody is watching this run (a bot message). Changes that are normally trusted to the review
   * window they open still go through confirmation, which an unattended run can only refuse.
   */
  unattended?: boolean;
  /**
   * Set only for a bot run whose account holds the shell grant, with the question's words in the
   * user's language. Nobody is at the desk to answer a dialog, so a shell call pauses the run with
   * this question instead, and the command it shows — never one written after the answer — runs
   * when the user approves it.
   */
  shellApproval?: (request: ShellConfirmRequest) => ShellApprovalText;
  /**
   * The same for a connector change, set only for the owner's own bot chat: the change pauses the
   * run as this question, and the call stored on it runs when the user approves it.
   */
  connectorApproval?: (request: McpConfirmRequest) => ShellApprovalText;
  /** Only these connectors' changes are put as questions; any other change is refused (`mcpAction`). */
  connectorApprovalServers?: readonly string[];
  /**
   * The user's saved memory and the rule for changing it, pre-rendered by the caller that decided
   * this run may use it. A helper never gets it: it cannot answer the user, so it has nothing to
   * remember and no reason to see what the user told Yobi about themself.
   */
  userMemory?: string;
  /**
   * The chat's recap rule (and the current recap), pre-rendered by a caller that keeps one. Rides
   * with the memory block — same place in the prompt, same actual-length reserve — and, like it,
   * never reaches a helper, whose text is not an answer.
   */
  recapRule?: string;
  /**
   * The chat message a bot request replies to and the group talk around it, shown before the GOAL
   * in every full prompt and charged like the evidence blocks. Never a helper's: its goal is the
   * model's own wording.
   */
  replyTo?: AgentReplyContext;
  recentChat?: readonly AgentChatLine[];
  /** The GOAL is about the group's talk itself: no conversation history, only `recentChat`. */
  chatRecap?: boolean;
  /** The page the GOAL's link points at, read before the run. */
  linkedPage?: AgentLinkedPage;
  /** Bot runs: connectors the GOAL names that the asker may not use here (`withheldConnectorsSection`). */
  withheldConnectors?: readonly string[];
  /** Working copies of the Office files attached to the GOAL, by the names the tools read. */
  attachedFiles?: readonly string[];
  /**
   * The user's answer preferences (tone, length, and for the user themself the nickname and custom
   * instructions), pre-rendered by the caller. Shares the memory block's slot and reserve; a helper
   * never gets it, since its text is an observation, not the answer.
   */
  answerPrefs?: string;
  /**
   * The preferences change how an answer reads (a tone, a length, standing instructions — not just
   * a nickname), so a research answer cannot go to the user as written: the model writes it.
   */
  prefsReshapeAnswers?: boolean;
  /**
   * The UI language's name, set by the caller when the "reply in the UI language" switch is on: every
   * answer is in it unless the user asks for another, whatever language they paste or quote. Unset,
   * the answer follows the user's own words. Never a helper's: its goal is the model's own wording.
   */
  answerLanguage?: string;
  /** Names the step titles' language for a helper, whose `answerLanguage` stays unset. */
  doingLanguage?: string;
  /** The user reads a non-Latin script, so an all-Latin step title is one in the wrong language: dropped. */
  rejectLatinDoing?: boolean;
  /**
   * What `draw_image` calls: draws on a web page and keeps the pictures for the answer. Only used
   * when the scope offers `draw_image` (`AgentToolScope.pictures`); a helper never gets either.
   */
  drawImage?: DrawImage;
  /**
   * Keeps the pictures a built-in connector's read saved (the metro map) for the answer. Not tied
   * to `draw_image`'s scope: nothing is drawn, the picture is the operator's own; a helper never gets it.
   */
  keepPictures?: (files: readonly string[]) => Promise<void>;
  /** Keeps lyrics outside the observations and history the model can read. */
  keepDisplayText?: (text: string) => void;
  /** Keeps the files a built-in connector's call wrote (an edited spreadsheet) for the answer. */
  keepDocuments?: (files: readonly string[]) => Promise<void>;
  /**
   * The absolute paths that are the run's own (the request's attachments, the files it made). A
   * run whose scope has no `file_read` (a bot account without the local grant) lets its connector
   * calls read only these.
   */
  ownFiles?: () => readonly string[];
  /**
   * What `export_file` calls: renders an answer as a file and keeps it for the answer. Only used
   * when the scope offers `export_file` (`AgentToolScope.documents`); a helper never gets either.
   */
  exportFile?: ExportFile;
  /** The installed skills to offer, instead of reading the skills folder (which is what absent means). */
  skillEntries?: readonly AgentSkillEntry[];
  /** A folder for an offered skill that is not installed: the staged draft a skill's test run loads. */
  skillDirOf?: (name: string) => string | null;
  /** A helper's skills: what the run that delegated to it offered, as offered. Only read with `readOnly`. */
  helperSkills?: readonly AgentSkillEntry[];
  /** The answer goes to a bot's chat on a phone: a skill is told, so it can use its compact form. */
  phoneChat?: boolean;
  /**
   * Looks up a BYOK target's context window (tokens) as its provider reports it; undefined (or a
   * failed lookup) keeps today's sizes. Asked once, at run setup, and only for a BYOK target.
   */
  getContextTokens?: (providerUrl: string) => Promise<number | undefined>;
  /** The window the run that delegated already looked up: a helper inherits it, never asks again. */
  contextTokens?: number;
}

/** The BYOK target's window, read once per run; a browser target never asks. */
async function runContextTokens(lean: boolean, providerUrl: string, options: AgentRunOptions): Promise<number | undefined> {
  if (!lean) return undefined;
  if (options.contextTokens !== undefined) return options.contextTokens;
  if (!options.getContextTokens) return undefined;
  return options.getContextTokens(providerUrl).catch(() => undefined);
}

interface RunEvidence {
  /** The changes this run proposed, with what became of each. */
  actions: ActionRecord[];
  evidence: EvidenceSnapshot;
}

export type AgentRunResult =
  | ({
    kind: 'answer'; title: string; answer: string; toolCalls: number; turns: number; writes: AgentWriteOutcome;
    /**
     * The research pages the answer cites, numbered as its links show them. The caller lists them
     * after the answer once the recap and memory lines are off its tail.
     */
    sources?: CitationSource[];
    /** Whether the answer covers the whole goal — decided by the model's own claim and how the run ended. */
    completion: AgentCompletion;
  } & RunEvidence)
  | ({
    kind: 'question'; question: string; choices?: string[]; toolCalls: number; turns: number;
    /** The program's question approving a shell command or a connector change (not the model's own); shown word for word. */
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

/** The progress line's event for one call: a research carries the depth it runs at, which names it. */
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

/**
 * `earlier` is that step's own observation, handed back with the refusal. Saying "its result is in
 * the steps above" is false once the step has been condensed or scrolled away, and the model then
 * retypes the arguments to get past the guard. Absent only when the earlier call is in
 * the same batch and has not been filed yet.
 */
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

/**
 * A BYOK run's pictures. A new run fails on one it cannot send; a run resumed after `ask_user`
 * goes on without them instead (a pasted picture's stash may be gone by then), since the turns
 * before the question already read them.
 */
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
  /** The observation characters a BYOK synthesis renders (`byokBudgets().synthScratch`). */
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
  helper: boolean,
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
      ...(helper ? { helper } : {}),
      ...(over.fit ? { scratchFit: over.fit } : {}),
    });
  // History first, then the observations against whatever the history decision left — the same
  // order the turn prompt uses, so the two cannot disagree about who yields to whom.
  const assembleFinish = (h: string): string => assemble({ history: h });
  const fitFor = (wrap: (prompt: string) => string, h: string): PromptFit =>
    scratchFitFor(providerUrl, wrap(assemble({ history: h, scratch: [] })), ceiling);
  // Built when sent, so a resend after Gemini's cap fell under it is built for the cap that holds.
  const finishPrompt = (): string => {
    const finishHistory = historyThatFits(assembleFinish, history, providerUrl);
    return assemble({ history: finishHistory, fit: fitFor((prompt) => prompt, finishHistory) });
  };

  const result = await resendIfGeminiCapFell(() => askJson<FinalAnswer>({
    basePrompt: finishPrompt(),
    // A request of its own on BYOK: appended to the run's conversation it would carry every
    // observation twice — the conversation's, and the 64,000 characters this prompt renders.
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
  // A BYOK helper's own floor and ceiling (`stepBudget`); otherwise the tier's.
  const turnFloor = pinnedMaxTurns === undefined && options.stepBudget ? options.stepBudget.initial : defaultMaxTurns(lean);
  const stepCap = pinnedMaxTurns === undefined && options.stepBudget ? options.stepBudget.cap : selfAssessedStepCap(lean);
  let maxTurns = pinnedMaxTurns ?? turnFloor;
  const planCap = planStepCap(lean);
  // Offered to the run the user is watching, and on BYOK to its helpers too (reads only: a helper's
  // scope has nothing else, and never `delegate`). A browser helper never batches: its one worker
  // window runs every call one after another anyway.
  const readOnly = options.readOnly === true;
  const batchGrammar = !readOnly || lean;
  const answerLanguage = readOnly ? undefined : options.answerLanguage;
  const askable = goalIsAskable(trimmedGoal, options);
  const baseScope = options.toolScope ?? FULL_TOOL_SCOPE;
  // Skills the user installed, for a run with `builtins` or one scoped to skills (a skill's test
  // run). A helper gets what the run that delegated offered, exactly as offered (its task is the
  // model's wording, so it never decides which skill the user named); read-only like the rest of it:
  // `use_skill` and the sandboxed JavaScript, never `shell`.
  const skillsOffered = readOnly
    ? [...(options.helperSkills ?? [])]
    : !(baseScope.builtins || baseScope.agentSkills)
      ? []
      : offeredSkills(options.skillEntries ?? await listAgentSkills().catch(() => []), trimmedGoal);
  const skillCatalog = renderSkillCatalog(skillsOffered, isByokTargetUrl(providerUrl) ? SKILLS_CATALOG_BUDGET_BYOK : SKILLS_CATALOG_BUDGET);
  // `use_skill` only with a SKILLS section to pick from. A helper never delegates again.
  const { agentSkills: _skillsAsked, ...scopeRest } = baseScope;
  const toolScope: AgentToolScope = readOnly
    ? { ...readOnlyScope(baseScope), ...(skillCatalog ? { agentSkills: true } : {}) }
    : { ...scopeRest, delegate: baseScope.builtins, ...(skillCatalog ? { agentSkills: true } : {}) };
  // The tool an offered skill is the guide to gets a line of its own beside the skills: the model
  // picks a tool it can see, and one named only inside a skill it has not loaded is not seen.
  const skillSection = skillCatalog && skillsOffered.some((entry) => entry.name === PRICE_SKILL)
    ? `${PRICE_SEARCH_BRIEF}\n${skillCatalog}`
    : skillCatalog;
  const toolCatalog = buildToolCatalog(toolScope, !catalogFitsInFull(providerUrl, toolScope, skillSection.length));
  // Part of the catalog, so every budget measured off `catalog` charges it (the MCP room first).
  const catalog = skillSection ? `${toolCatalog}\n${skillSection}` : toolCatalog;
  // The web switch off removes these from the catalog; the prose and the worked examples follow it.
  const webTools = toolScope.skills.includes('research');
  // The answer preferences and the recap rule share the memory block's slot: all shape the final
  // answer, and the reserve below charges whatever is really sent.
  const userMemory = readOnly
    ? ''
    : [options.answerPrefs, options.userMemory, options.recapRule]
      .map((block) => (block ?? '').trim()).filter(Boolean).join('\n');
  const hooks = finishHooks(userMemory);
  // Capped once, here, so every budget computed below sees the length that will really be sent;
  // everything else competing for a capped prompt yields to the cap.
  const baseline = (over: { goal: string } & ChatContext): string => buildTurnPrompt({
    catalog, scratch: [], mustFinish: false, lean, allowAsk: true,
    // Measured WITH the own-data rule although the MCP index is not built yet: the baseline may
    // never come out shorter than the prompt this run really sends, or the goal is handed room the
    // provider's cap does not have and the tail — the action instruction — comes off the end.
    userDataSources: true,
    userMemory,
    answerLanguage,
    doingLanguage: options.doingLanguage,
    ...(options.knowledgeOnly ? { knowledgeOnly: options.knowledgeOnly } : {}),
    // Same reason: a run that may be shown the batch shape is measured with it.
    batchGrammar,
    ...over,
  });
  // The group talk yields first, so a long recap never costs the request its own words.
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
  const workspaceDir = await agentWorkspaceDir();
  const providerLabel = getProviderLabel(providerUrl);
  // Every BYOK size this run is held to, read once, from the window the provider reports (a helper
  // inherits the delegating run's); unknown keeps today's sizes. Reassigned at most once, when the
  // endpoint refuses a sized request (`stepDownWindow`).
  let contextTokens = await runContextTokens(lean, providerUrl, options);
  let byok = byokBudgets(contextTokens);
  if (lean && !readOnly) {
    sendLog(`📐 [Agent] BYOK context window ${contextTokens === undefined ? 'unknown' : `${contextTokens} tokens`} — transcript budget ${byok.scratchTotal} chars, observation ${byok.observationLimit}, token budget ${byok.tokenBudget}`);
  }
  let observationLimit = lean ? byok.observationLimit : BROWSER_OBSERVATION_LIMIT;
  let deltaObservationLimit = lean ? byok.observationLimit : BROWSER_DELTA_OBSERVATION_LIMIT;
  let steppedDown = false;
  /**
   * A sized BYOK run whose request the endpoint refused for its size (a context-length 400/413, or
   * a 429 that outlived the transport retries) goes on at today's sizes: the window the provider
   * reported is not always the one it enforces (a proxy, a tier, a tokenizer heavier than the one
   * we sized for). Once per run; never on a browser provider, never on a run already at today's.
   */
  const stepDownWindow = (err: unknown, where: string): boolean => {
    if (!lean || steppedDown || !budgetsAboveDefault(byok)) return false;
    const reason = windowStepDownReason(err);
    if (!reason) return false;
    steppedDown = true;
    byok = steppedDownBudgets(byok);
    observationLimit = byok.observationLimit;
    deltaObservationLimit = byok.observationLimit;
    // A helper started after this sizes itself the same way: unknown, so today's sizes.
    contextTokens = undefined;
    sendLog(`📉 [Agent] ${where}: ${reason === 'overflow' ? 'the request did not fit the model\'s window' : 'still rate limited'} — going on at today's sizes (transcript budget ${byok.scratchTotal} chars, observation ${byok.observationLimit}) and asking again`);
    return true;
  };

  const mcpRegistry = getMcpRegistry();
  const scopedIds = options.mcpServerIds;
  // Filter the grants BEFORE buildMcpIndex: handles are slugified with -2/-3 collision suffixes, so
  // filtering afterwards can leave a `notion-2` with no `notion` and a validator error listing a
  // phantom set. The named servers are a view of that one index (`subIndex`), same handles.
  const noConnectors = options.noConnectors === true;
  const allowedIds = options.allowedMcpServerIds;
  const deniedIds = options.deniedMcpServerIds;
  // A helper's servers were connected by the run that delegated to it.
  if (mcpRegistry && !noConnectors && !readOnly) {
    await connectServersForRun(mcpRegistry, {
      ...(scopedIds?.length ? { declared: scopedIds } : {}),
      ...(allowedIds ? { allowed: allowedIds } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
      onConnecting: (server) => options.onProgress?.({ stage: 'connecting', server }),
    });
  }
  const mcpServers =(noConnectors ? [] : mcpRegistry?.getAgentTools() ?? [])
    .filter((server) => !allowedIds || allowedIds.includes(server.serverId))
    .filter((server) => !deniedIds?.includes(server.serverId))
    // A helper is shown the reads only, so a change is not even a shape it can propose.
    .map((server) => (readOnly
      ? { ...server, tools: server.tools.filter((tool) => resolveToolContract(server.serverId, tool).risk({}) === 'read') }
      : server));
  // Every server the run may reach, named or not: `call_mcp`, `tool_help` and the gates read this.
  const mcpIndex = buildMcpIndex(mcpServers);
  const mcpCandidate = mcpRegistry !== null && hasMcpTools(mcpIndex);
  // Declared = the user named these connectors themselves (a `/notion`-style disclosure that then
  // sticks to the conversation), as opposed to plain `/agent` sweeping up everything connected.
  const declared = (scopedIds?.length ?? 0) > 0;
  // Naming one puts it first, in full; it does not take the others away. The others stay one line each, as in an
  // undeclared run's summary, and open with `tool_help`. Only those already connected: the wait
  // for a connection is spent on the servers the user named.
  const shownIndex = declared ? subIndex(mcpIndex, (id) => scopedIds?.includes(id) === true) : mcpIndex;
  const otherIndex = declared ? subIndex(mcpIndex, (id) => scopedIds?.includes(id) !== true) : null;
  // Read off the index, not the scope: an undeclared `/agent` run sweeps up every connected server,
  // and those are exactly the runs where nothing else tells the model its own data is reachable.
  const userDataSources = mcpIndex.handles.some((server) => server.userData);
  // A declared connector that cannot answer is an error even though the run has other tools to
  // fall back on. Falling back silently would let the user watch the agent solve their Notion
  // question by searching the web, with nothing anywhere saying Notion was never reachable.
  if (declared && (!mcpCandidate || !hasMcpTools(shownIndex))) {
    throw new AgentScopeError('not-connected');
  }

  // What the user said is the one source a gate may treat as the user's own words; the answers to
  // earlier questions in this run count, the model's prose about them does not. Approving a shell
  // command is not one of them: "1. Run" says nothing about what else the user wants done.
  const asked = (options.resumeFrom ?? []).filter((entry) => isModelQuestion(entry) && entry.observation);
  const askAnswers = asked.map((entry) => entry.observation);
  // Whether the user agreed is read from which choice they picked, never from their words.
  const lastAsked = asked.at(-1);
  const askPickedFirst = lastAsked !== undefined && isShellApproved(lastAsked);
  const runWords = [trimmedGoal, ...askAnswers].join('\n');
  // A helper's goal is the model's own wording, so it never decides depth on the user's behalf.
  const deepAsked = !readOnly && asksForDeepResearch(runWords);
  let deepUsed = false;
  const researchDepth = (): ResearchDepth => ({ asked: deepAsked, deepAvailable: !deepUsed });
  /** A research that runs deep spends the run's one deep research; planning it for a log line does not. */
  const noteDepth = (config: Record<string, string>): void => {
    if (config.depth === 'deep') deepUsed = true;
  };
  const ledger = createLedger(runWords, options.priorEvidence);
  const evidenceOut = (): RunEvidence => ({ actions: [...ledger.actions], evidence: ledger.snapshot(true) });
  const earlierActions = readOnly ? '' : renderActionLines(ledger.priorActions);
  // Read off the servers the catalog lists in full: an unnamed one in a declared run is a summary
  // line, and its rules would take the named ones' room on a capped page. A change on it still goes
  // through the action gate's confirmation like any other.
  const changeTools = !readOnly && mcpCandidate && shownIndex.handles
    .some((server) => server.tools.some((tool) => resolveToolContract(server.serverId, tool).risk({}) !== 'read'));
  // The notes explain the change tools; a helper is shown none, so they would only name tools it lacks.
  const notes = mcpCandidate && !readOnly ? connectorNotes(shownIndex.handles).join('\n') : '';
  // A helper is shown the office tool's reads only, so it never gets the tool named as a way to write.
  const officeHandle = mcpCandidate && !readOnly
    ? mcpIndex.handles.find((server) => server.serverId === BUILTIN_OFFICE_SERVER_ID && server.tools.some((tool) => tool.name === OFFICE_TOOL_NAME))?.handle
    : undefined;
  const siteRules = siteFileRules(providerUrl, officeHandle);
  const officeServer = mcpIndex.handles.find((server) => server.serverId === BUILTIN_OFFICE_SERVER_ID)?.handle;
  // Charged like the goal: these blocks sit in every turn prompt and none can be trimmed later. The
  // memory is its real length, not an estimate — it is known before the first turn and never grows.
  const evidenceReserve = (earlierActions ? earlierActions.length + EVIDENCE_HEADING_CHARS : 0)
    + (changeTools ? CHANGE_RULES_EST + RUNTIME_CONTEXT_MAX + EVIDENCE_HEADING_CHARS : 0)
    + (userMemory ? userMemory.length + 2 : 0)
    // The recap and memory reminders repeated where the finish shape is described, charged like their sections.
    + (hooks ? hooks.length + 4 : 0)
    + (siteRules.length > 0 ? measureFor(providerUrl)(siteRules.join('\n')) + 2 : 0)
    // In the provider's own unit: a recap of Chinese chat is three times its length in bytes.
    + measureFor(providerUrl)(chatSections(chat).join('\n'));

  const { buildAgentHistory, historyPromptCost, MCP_CATALOG_RESERVE } = await import('./agentContext');
  // A question about the group's talk is answered from that talk: the bot's own earlier answers to
  // this person would be taken for "the discussion above" and summarised instead.
  const history = chat.chatRecap ? '' : await buildAgentHistory({
    ...(options.conversationPath ? { conversationPath: options.conversationPath } : {}),
    ...(options.temporaryChat ? { temporaryChat: true } : {}),
    providerUrl,
    catalogLen: catalog.length,
    goalLen: promptGoal.length + evidenceReserve,
    // The reserve, not the window: `renderScratch` prints the last `SCRATCH_IN_PROMPT_MCP_CAPPED`
    // observations, but a browser run sends the full prompt only on turn 1 (empty scratchpad)
    // and on a thread-loss rebuild; every other turn is a delta carrying one observation.
    mcpReserve: mcpCandidate
      ? mcpScratchReserveChars(MCP_SCRATCH_RESERVE_SLOTS, observationLimit) + MCP_CATALOG_RESERVE
      : 0,
  });
  const historyCost = historyPromptCost(history, providerUrl);

  // Both budgets must charge the SAME reserve as the history above. Whichever is computed second
  // is otherwise handed a negative and drops silently to zero — and for the MCP catalog that
  // means every connector disappearing from the prompt with nothing reporting it.
  const mcpBudget = mcpCandidate
    ? mcpCatalogBudgetChars(providerUrl, catalog.length, promptGoal.length + evidenceReserve, MCP_SCRATCH_RESERVE_SLOTS, observationLimit, historyCost)
    : 0;
  // The heading says the connectors were declared, because that is the whole signal the user is
  // sending: they are not ordering a tool call, they are telling the model which servers are on
  // the table and leaving the judgement of whether to use one to the model.
  const mcpHeading = declared
    ? 'MCP TOOLS — the user connected these servers for this conversation, so prefer one of them when it fits the request; if none fits, use your other tools. Call with "call_mcp":'
    : 'MCP TOOLS (external tools from your connected servers; call with "call_mcp"):';
  const mcpBriefFooter = `A line marked ${OPTS_MARKER} lists only its REQUIRED arguments; call "${AGENT_HELP_TOOL}" with "<server>:<tool>" for that tool's full entry and input schema.`;
  const mcpToolTotal = mcpIndex.handles.reduce((sum, server) => sum + server.tools.length, 0);
  const summarise = mcpCandidate && !declared && mcpToolTotal > MCP_SUMMARY_THRESHOLD;
  const mcpSectionHeading = summarise
    ? `MCP TOOLS (your connected servers — open one with "${AGENT_HELP_TOOL}", then call with "call_mcp"):`
    : mcpHeading;
  const mcpSectionFooter = summarise ? '' : mcpBriefFooter;
  // The heading and footer are charged here, not left to SAFETY_MARGIN: the heading is long
  // enough to matter.
  const mcpOverhead = mcpSectionHeading.length + mcpSectionFooter.length + 2 + (notes ? notes.length + 1 : 0);
  const summaryText = summarise ? buildMcpSummary(mcpIndex) : '';
  // A summary is not an omission: every tool behind these handles stays reachable through
  // `tool_help`, and `resolveMcpTool` matches the runtime index rather than the rendered text.
  const mcpSection = summarise
    ? mcpBudget > mcpOverhead + summaryText.length
      ? { text: summaryText, includedCount: mcpToolTotal, omitted: 0, brief: false }
      : { text: '', includedCount: 0, omitted: 0, brief: false }
    : mcpBudget > mcpOverhead
      ? buildMcpCatalog(shownIndex, mcpBudget - mcpOverhead)
      : { text: '', includedCount: 0, omitted: 0, brief: false };
  const mcpEnabled = mcpSection.includedCount > 0;
  // The servers the user did not name, after the named ones have taken what they need: one summary
  // line each, left out only when the budget cannot hold them (the named ones come first).
  const otherSummary = otherIndex && hasMcpTools(otherIndex) ? buildMcpSummary(otherIndex) : '';
  const otherRoom = mcpBudget - mcpOverhead - mcpSection.text.length - OTHER_SERVERS_HEADING.length - 2;
  const otherSection = mcpEnabled && otherSummary && otherRoom >= otherSummary.length
    ? [OTHER_SERVERS_HEADING, otherSummary]
    : [];
  if (otherSummary && otherSection.length === 0) {
    sendLog(`⚠️ [Agent] ${otherIndex?.handles.length ?? 0} other connector(s) left out — ${providerLabel}'s input limit fits only the named one(s)`);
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
  // BYOK has no window of steps, only a budget (`renderScratch` condenses what does not fit): a
  // count let three short weather readings fall out of view while the budget sat nearly empty.
  const scratchSlots = lean ? Number.POSITIVE_INFINITY : mcpEnabled ? SCRATCH_IN_PROMPT_MCP_CAPPED : SCRATCH_IN_PROMPT;
  // As wide as this run's keys run helpers at once, never under the usual batch: one key keeps three.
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
    const hint = connectorNamedAsTool(mcpIndex, obj.tool);
    return hint ? { ok: false, error: hint } : checked;
  };
  // A first action without "intent" leaves the run to reads and edits for good, so plain goals
  // end held back as things nobody asked for. It can
  // be asked for once more only here: no tool result is in the prompt yet, so nothing but the GOAL
  // can have shaped the answer. Once, so a model that never sends it still runs.
  let intentReasked = false;
  // An unattended run has every change refused anyway, so what it declares changes nothing.
  const changesCanRun = !options.unattended || options.connectorApproval !== undefined;
  const missesIntent = (decision: AgentDecision): boolean => changeTools && changesCanRun && intentOpen && !intentReasked
    && intent === null && decision.intent === undefined && plan.steps.length === 0 && scratch.length === 0
    && (decision.action === 'call_mcp' || decision.action === 'call_tools');
  // A chat site's finish that names a file nothing in this run holds is asked once to make it
  // with a tool; once, and with the finish kept as the fallback, so a true answer still lands.
  let unseenFileAsked = isByokTargetUrl(providerUrl);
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
    if (!parsed.ok || !parsed.value || !missesIntent(parsed.value)) return parsed;
    intentReasked = true;
    return { ok: false, error: 'This first action must also include "intent": {"change": [...], "content": ...}, as the rules say.', otherwise: parsed.value };
  };

  const reasoningTimeoutMs = deps.getResponseTimeoutMs?.() ?? DEFAULT_REASONING_TIMEOUT_MS;
  const budgetMs = Math.max(MIN_TURN_BUDGET_MS, options.totalBudgetMs ?? DEFAULT_TOTAL_BUDGET_MS);
  const startedAt = Date.now();
  // Time spent waiting for the USER is not time the agent spent working. Without this, clicking
  // Allow on a shell confirmation can immediately trip `mustFinish` on the turn it approved.
  let pausedMs = 0;
  const remainingMs = (): number => budgetMs - (Date.now() - startedAt - pausedMs);
  const askUser = async (request: AgentConfirmRequest): Promise<boolean> => {
    if (!options.onConfirm) return false;
    // Every confirmation, not only a connector's: the bubble must say the run is waiting on the user.
    options.onTrace?.({ kind: 'stage', turn: activeStep, label: 'confirming' });
    const at = Date.now();
    try {
      return await options.onConfirm(request);
    } finally {
      // Capped, because a refund cannot tell "the user was thinking" from "nobody was there": each
      // unanswered dialog denies itself after 10 minutes, and uncapped refunds let an abandoned run
      // hold the external queue slot indefinitely.
      pausedMs = Math.min(MAX_CONFIRM_REFUND_MS, pausedMs + (Date.now() - at));
      // The approved work runs under this stage otherwise, and the line would say it waits on the user.
      options.onTrace?.({ kind: 'answered', turn: activeStep });
    }
  };
  const scratch: ScratchEntry[] = (options.resumeFrom ?? []).map((entry) => ({
    thought: entry.thought,
    tool: entry.tool,
    config: entry.config,
    observation: entry.observation,
  }));
  const signatures = new Map<string, number>();
  /** Reads made since the last change landed, connector reads from a resumed run included. */
  const readsBeforeChange = new Set<string>();
  (options.resumeFrom ?? []).forEach((entry, index) => {
    if (entry.status === 'ok') signatures.set(callSignature(entry.tool, entry.config), index + 1);
  });
  for (const entry of options.resumeFrom ?? []) {
    if (entry.status !== 'ok' || entry.tool === AGENT_ASK_TOOL) continue;
    ledger.addObservation(`${JSON.stringify(entry.config)}\n${entry.observation}`);
    const handle = entry.tool.startsWith('mcp:') ? mcpIndex.byHandle.get(entry.config.server ?? '') : undefined;
    const tool = handle?.tools.find((candidate) => candidate.name === entry.tool.slice('mcp:'.length));
    if (!handle || !tool) continue;
    try {
      const args = JSON.parse(entry.config.arguments ?? '{}') as Record<string, unknown>;
      const contract = resolveToolContract(handle.serverId, tool);
      ledger.add(contract.extractFacts?.(args, entry.observation) ?? []);
      // A fetch before the question is what checks a change made after the answer.
      if (contract.risk(args) === 'read') readsBeforeChange.add(callSignature(entry.tool, entry.config));
    } catch {
      // A resumed step whose arguments no longer parse contributes its text, not its facts.
    }
  }
  /**
   * Step number → the FULL observation of a step that already holds a finished answer.
   *
   * Full, not the truncated copy the prompt showed: the model judges deliverability from what it
   * can see, but what the user receives should be the whole cited answer `research` produced.
   * Resumed steps are absent on purpose — their untruncated text did not survive the pause.
   */
  const deliverables = new Map<number, string>();
  /**
   * The step whose trace row a confirmation or a flow build reports on. A flow build runs alone,
   * and a batch that holds a change runs its calls one at a time (`sequential`), so no two calls
   * that can confirm or build are ever running at once — one variable is enough.
   */
  let activeStep = 0;
  let intent: GoalIntent | null = options.intent ?? null;
  let intentOpen = true;
  const gate = { blocked: 0, autoContext: 0 };

  const subtaskCapMs = lean ? SUBTASK_BUDGET_MS_BYOK : SUBTASK_BUDGET_MS;
  /** Each helper's time, set when a turn's calls start (`helperShareMs`). */
  let helperBudgetMs = subtaskCapMs;

  /** Step number → what the helper of that `delegate` step did, for the step's record. */
  const helperSteps = new Map<number, AgentHelperStep[]>();

  /**
   * What the `delegate` row at `step` shows of its helper: each call it makes (sent when it starts,
   * and once more with its `status` when it ends — the second replaces the first), the research
   * checklist it is running, and its stages. Everything else of the helper's stays with the helper.
   *
   * The row has one research checklist, replaced whole by each one sent: a helper running two or
   * three research calls side by side shows only its newest one still running, and an older one
   * again once every newer one has settled — not each in turn, overwriting the others.
   */
  const forwardHelperEvent = (event: AgentTraceEvent, step: number, view: HelperView): void => {
    const { used, at: helperAt, researching } = view;
    if (event.kind === 'research') {
      researching.add(event.turn);
      if (event.turn !== Math.max(...researching)) return;
      options.onTrace?.({ kind: 'research', turn: step, progress: event.progress, helperStep: event.turn });
      return;
    }
    if (event.kind === 'stage') {
      options.onTrace?.({ kind: 'stage', turn: step, label: event.label, ...(event.detail ? { detail: event.detail } : {}) });
      return;
    }
    const steps = helperSteps.get(step) ?? [];
    if (event.kind === 'observation') {
      researching.delete(event.turn);
      const at = helperAt.get(event.turn);
      if (at === undefined || !steps[at]) return;
      const settled: AgentHelperStep = { ...steps[at], status: event.status };
      helperSteps.set(step, steps.map((existing, index) => (index === at ? settled : existing)));
      options.onTrace?.({ kind: 'helper', turn: step, step: settled, helperStep: event.turn });
      return;
    }
    if (event.kind !== 'tool') return;
    used.push(event.tool);
    const param = stepParam(event.tool, event.config);
    const helperStep: AgentHelperStep = { tool: event.tool, ...(param ? { param } : {}), ...(event.doing ? { doing: event.doing } : {}) };
    helperAt.set(event.turn, steps.length);
    helperSteps.set(step, [...steps, helperStep]);
    options.onTrace?.({ kind: 'helper', turn: step, step: helperStep, helperStep: event.turn });
  };

  /**
   * The main agent hands a reading job to a helper with a clean context, and gets back findings
   * plus the evidence the helper actually read — so an id the helper found satisfies this run's
   * gate, but nothing the helper merely wrote does.
   */
  const runSubtask = async (task: string, step: number): Promise<BuiltinOutcome> => {
    const view: HelperView = { used: [], at: new Map(), researching: new Set() };
    const { used } = view;
    try {
      const helper = await runAgent(task, providerUrl, deps, {
        readOnly: true,
        // Negotiable on BYOK (not pinned, so `steps_needed` can raise it), pinned on a browser provider.
        ...(lean ? { stepBudget: { initial: SUBTASK_MAX_TURNS, cap: SUBTASK_MAX_TURNS_BYOK } } : { maxTurns: SUBTASK_MAX_TURNS }),
        // The share set when its turn's calls started, so a helper queued behind others on the same
        // key gets as long as the first; still never past what the run has left.
        totalBudgetMs: Math.max(MIN_TURN_BUDGET_MS, Math.min(remainingMs(), helperBudgetMs)),
        toolScope: baseScope,
        ...(options.ownFiles ? { ownFiles: options.ownFiles } : {}),
        ...(scopedIds ? { mcpServerIds: scopedIds } : {}),
        ...(noConnectors ? { noConnectors } : {}),
        ...(allowedIds ? { allowedMcpServerIds: allowedIds } : {}),
        ...(deniedIds ? { deniedMcpServerIds: deniedIds } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
        // The title's language alone: the helper's own answer still follows its task.
        ...(answerLanguage ? { doingLanguage: answerLanguage } : {}),
        ...(options.rejectLatinDoing ? { rejectLatinDoing: true } : {}),
        // The skills this run offered, read-only in the helper (no `shell` there).
        ...(toolScope.agentSkills && skillsOffered.length > 0 ? { helperSkills: skillsOffered } : {}),
        ...(options.skillDirOf ? { skillDirOf: options.skillDirOf } : {}),
        // The same model, so the same window: looked up once by this run.
        ...(contextTokens !== undefined ? { contextTokens } : {}),
        onTrace: (event) => forwardHelperEvent(event, step, view),
      });
      ledger.absorb(helper.evidence);
      if (helper.kind !== 'answer') return { observation: 'ERROR: The helper stopped without findings.', status: 'error' };
      sendLog(`🤝 [Agent] helper finished after ${helper.toolCalls} tool call(s)`);
      const tools = used.length > 0 ? ` (read with: ${[...new Set(used)].join(', ')})` : '';
      // Said by the code, not left to the helper's prose: a helper cut off by its 8 turns writes a
      // confident summary like any other, and the main run would build on it as the whole picture.
      const gap = helper.completion.status === 'partial'
        ? `\nINCOMPLETE — ${helper.completion.missing ?? 'the helper stopped at its step limit'}.`
        : '';
      // The helper's linked markers number its own pages from [1], like a research call's: they go
      // back with its sources so this run's pool renumbers them (`runCall`), and its [1] never
      // collides with a page this run already cited as [1].
      const sources = (helper.sources ?? []).map((source) => ({ title: source.title, link: source.url }));
      return {
        observation: `Helper findings${tools}:\n${helper.title ? `${helper.title}\n` : ''}${helper.answer}${gap}`,
        status: 'ok',
        ...(sources.length > 0 ? { sources } : {}),
      };
    } catch (err) {
      if (err instanceof FlowAbortError) throw err;
      return { observation: `ERROR: The helper failed: ${err instanceof Error ? err.message : String(err)}`, status: 'error' };
    }
  };

  const builtinCtx: BuiltinDeps = {
    deps,
    providerUrl,
    assessed: null,
    remainingMs,
    // `activeStep` is read at call time, not captured: the context outlives any one call.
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
    // This run's words only. The ledger also holds every earlier prompt of the conversation, and
    // a "tell me…" three questions ago is not the user saying this flow is for them.
    userWords: () => runWords,
    // Through `askUser`, like the other two confirm sites — otherwise the time a user spends
    // reading a generated flow is the only think-time still billed to the agent's wall clock.
    ...(options.onConfirm ? { confirm: askUser } : {}),
    ...(options.flowApproval ? { holdFlows: options.flowApproval.hold } : {}),
    ...(options.onEnableFlow ? { enableFlow: options.onEnableFlow } : {}),
    ...(toolScope.delegate ? { runSubtask } : {}),
    ...(toolScope.pictures && options.drawImage ? { drawImage: options.drawImage } : {}),
    ...(toolScope.documents && options.exportFile ? { exportFile: options.exportFile } : {}),
    ...(toolScope.knowledge?.length ? { knowledge: toolScope.knowledge } : {}),
    // A helper's words are the model's own task, so its `kb_search` searches the keywords only.
    ...(readOnly ? {} : { asker: { words: runWords, history, ...(answerLanguage ? { uiLanguage: true } : {}) } }),
    ...(toolScope.agentSkills
      ? { skills: { entries: skillsOffered, loaded: skillsLoadedBefore(skillsOffered, options.resumeFrom ?? []), shell: toolScope.skills.includes('shell'), namedTools: skillNamedTools(toolScope), ...(options.phoneChat ? { phoneChat: true } : {}), ...(officeServer ? { programRoutes: { [OFFICE_TOOL_NAME]: officeViaConnector(officeServer) } } : {}), ...(options.skillDirOf ? { dirOf: options.skillDirOf } : {}) } }
      : {}),
  };
  const citations = createCitationPool();
  const callCtx: CallContext = {
    citations,
    // A helper's goal is the model's own wording: its research answers in the UI language as before.
    ...(readOnly ? {} : { asker: { words: runWords, history, ...(answerLanguage ? { uiLanguage: true } : {}) } }),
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
    workspaceDir,
    remainingMs,
    ...(options.keepPictures ? { keepPictures: options.keepPictures } : {}),
    ...(options.keepDisplayText ? { keepDisplayText: options.keepDisplayText } : {}),
    ...(options.keepDocuments ? { keepDocuments: options.keepDocuments } : {}),
    // The local grant is `file_read` in the run's scope: without it no connector reads this
    // computer's files either, only the run's own, so a chat without the grant never gets one.
    ...(baseScope.skills.includes('file_read') ? {} : { callAccess: () => ({ localFiles: false, ownFiles: options.ownFiles?.() ?? [] }) }),
    // A chat that takes no file (a LINE official account) is the run without `documents`.
    ...(baseScope.documents === true ? {} : { deliversFiles: false }),
    ...(officeServer ? { officeServer } : {}),
    ...(options.onTrace ? { onTrace: options.onTrace } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  };

  let lastRawDecision = '';
  let staleReads = 0;
  /** A turn already rebuilt because Gemini's cap fell under it; only once per run. */
  let rebuiltForCap = false;
  /** The next turn starts its BYOK conversation over, at the sizes `stepDownWindow` set. */
  let rebuildAfterStepDown = false;
  let budgetSettled = false;

  let toolCalls = scratch.length;
  let helpCalls = 0;
  let skillReads = 0;
  let consecutiveErrors = 0;
  /** Turns in a row whose reply was still unusable after its repairs. */
  let invalidTurns = 0;
  /**
   * The last observation did not fit its slot. The model cannot see this for itself — the cut
   * happens after it chose what to read — so the run would otherwise keep reading pages into a
   * prompt that is already dropping them. Recomputed every turn, never latched: the hint has to
   * stop being true the moment it stops being true.
   */
  let observationCut = false;
  /** The same, against what a delta carries — the cap a live thread actually read it under. */
  let deltaObservationCut = false;
  /**
   * A `finish` whose own `done` said the goal is not achieved, sent back once for another try while
   * steps remain. `pending` is true for the single turn that has to be told so; `steps` is the
   * scratch length at the hold, so a run that gathers nothing more delivers this answer as it was
   * instead of paying a synthesis round trip to rewrite it from the same evidence. `progress` is
   * `progressSteps` at the hold: a second hold needs new work since, not a step that failed or only
   * looked something up.
   */
  let heldFinish: { title: string; content: string; missing: string; steps: number; progress: number; pending: boolean } | null = null;
  let holds = 0;
  /**
   * Steps that worked and were not a `tool_help` look-up: a look-up alone is not new work that
   * earns a second hold.
   */
  let progressSteps = 0;
  /**
   * Turns in a row with no step that worked: a reply still unusable after its repairs, calls that
   * all failed or only looked something up, a held "not done". A run can go a broken batch,
   * then ten turns of its own Python, bad JSON and look-ups for 18 minutes with no two unusable
   * replies in a row, which the stall guard never sees. Turns, not seconds: one sound browser turn
   * takes 20 s to 2 min, so a timer would end healthy runs.
   */
  let idleTurns = 0;
  /** Counts this turn as one without progress; true when the run should stop and answer now. */
  let stoppedIdle = false;
  const noProgress = (at: number, lastTurn: boolean, why: string): boolean => {
    idleTurns += 1;
    if (idleTurns < MAX_IDLE_TURNS || lastTurn || scratch.length === 0) return false;
    stoppedIdle = true;
    sendLog(`🛑 [Agent] turn ${at}: ${idleTurns} turns in a row without progress (${why}) — answering from what it has`);
    return true;
  };
  /** Connector tools that answered without an error this run, as `<server>:<tool>`. */
  const workingTools = new Set<string>();
  const plan: AgentPlan = emptyPlan();
  if (options.resumePlan) applyPlanUpdate(plan, options.resumePlan.steps, options.resumePlan.done, planCap);
  /**
   * BYOK's one re-estimate of the step limit: offered once, when the limit is near and the plan is
   * not done; used once it actually raised the limit. A browser run, or a pinned one, never has it.
   */
  let reestimateOffered = false;
  let reestimateUsed = false;
  const session = lean
    ? createProviderSession(undefined, true, await runImages(providerUrl, options))
    : createProviderSession(options.attachments);
  /**
   * Native tool calling (BYOK only, `nativeFunctions.ts`): the run acts through a fixed set of
   * functions instead of writing its action as JSON text. Decided once per run and logged; the set
   * is built once, from run-constant facts, so every request sends it byte-identical (it heads the
   * cached prefix). An endpoint that refuses tools turns it off for the rest of the run, and the
   * turn is asked again from a conversation rebuilt in JSON text (`ByokToolsUnsupported`).
   */
  const nativeSwitch = lean ? nativeToolsFor(providerUrl) : null;
  let nativeMode = nativeSwitch?.on === true;
  if (nativeSwitch) {
    sendLog(nativeSwitch.on
      ? `🔧 [Agent] native tool calling: ${nativeSwitch.dialect}`
      : `🔧 [Agent] native tool calling: off (${nativeSwitch.reason})`);
  }
  const functionSpecs = nativeMode
    ? agentFunctionSpecs({ mcp: mcpEnabled, ask: askable && !readOnly, deliver: toolScope.skills.some(isDeliverableSkill) })
    : [];
  /** The next turn starts its conversation over in JSON text: the endpoint refused the tools. */
  let rebuildForEnvelope = false;
  /** The rules as of the previous turn, so a delta can say what changed (`deltaRuleNotices`). */
  let ruleState: DeltaRuleState | null = null;
  let budgetWarned = false;
  const spentTokens = (): number | null => {
    if (!lean) return null;
    const spent = currentScopeTokens();
    return spent ? spent.input + spent.output : null;
  };
  /**
   * A BYOK helper's own share: what it spent since it started, against
   * `helperTokenBudget`. The meter is the whole run's (one scope, no nesting), so the share is a
   * delta from here and also counts a sibling helper running beside it — it only ever bites early.
   * The whole run's budget and ceiling still apply to the helper as they are.
   */
  const helperBaseline = readOnly && lean ? spentTokens() : null;
  const overTokenBudget = (): boolean => {
    const total = spentTokens();
    if (total === null) return false;
    const own = helperBaseline === null ? null : total - helperBaseline;
    const overOwn = own !== null && own >= byok.helperTokenBudget;
    if (total < byok.tokenBudget && !overOwn) return false;
    if (!budgetWarned) {
      budgetWarned = true;
      sendLog(total < byok.tokenBudget
        ? `⚠️ /agent helper reached its ${byok.helperTokenBudget} token share (${own} spent) — answering with what it has`
        : `⚠️ /agent reached its ${byok.tokenBudget} token budget (${total} spent) — answering with what it has`);
    }
    return true;
  };
  const overTokenCeiling = (): boolean => {
    const total = spentTokens();
    return total !== null && total >= byok.tokenCeiling;
  };

  const writes: AgentWriteOutcome = { ...NO_WRITES };
  /** How many scratch entries the previous turn added: one call, or a whole batch for the delta. */
  let lastBatchSize = 1;
  /**
   * A TURN is one decision by the model; a STEP is one scratch entry. A batch makes one turn several
   * steps, so the step ceiling counts turns while everything the model or the UI numbers counts
   * steps. Old records carry no `turn` and were written one step per turn, so their index is it.
   */
  const resumedTurns = (options.resumeFrom ?? []).reduce((max, entry) => Math.max(max, entry.turn ?? entry.index), 0);
  let turnsUsed = resumedTurns;
  const answered = (title: string, answer: string, turns: number, completion: AgentCompletion): AgentRunResult => {
    if (completion.status === 'partial') {
      sendLog(`🏁 [Agent] answered as partial (${completion.reason})${completion.missing ? ` — missing: ${completion.missing}` : ''}`);
    }
    // Every way out — finish, deliver, a research answer as is, the final synthesis — gets its
    // citations linked and renumbered the same way.
    const { text, sources } = relinkCitations(answer, citations);
    return { kind: 'answer', title, answer: text, sources, toolCalls, turns, writes, completion, ...evidenceOut() };
  };

  /**
   * Runs a call the user approved in the chat, before the model is asked anything: the answer
   * approved what was stored on the question, and that is what runs. Nothing is asked again — the
   * answer was the approval. A run resumed on the desktop has no chat question behind it in this
   * sense: it gets the dialog, as any such call there does.
   */
  const runApproved = async (
    call: AgentAction | McpAction,
    approvedInChat: boolean,
    /** Does the work instead of `runCall` — a held flow is saved, not built again. */
    execute?: () => Promise<{ observation: string; status: 'ok' | 'error'; write: boolean; landed: boolean }>,
  ): Promise<void> => {
    const step = scratch.length + 1;
    activeStep = step;
    const { label, config } = planCall(call, providerUrl, researchDepth());
    noteDepth(config);
    const signature = callSignature(label, config);
    const startedAt = Date.now();
    // The call was proposed on the question's turn, and so was its title.
    const doing = options.resumeFrom?.at(-1)?.doing;
    const titled = doing ? { doing } : {};
    toolCalls++;
    const serverName = call.action === 'call_mcp' ? findMcpServer(mcpIndex, call.server)?.serverName : undefined;
    options.onProgress?.(toolProgress(label, config, serverName));
    options.onTrace?.({ kind: 'tool', turn: step, tool: label, config, ...titled });
    sendLog(`🤖 [Agent] running the approved ${label} ${maskSecrets(JSON.stringify(config), true)}`);
    const approvedCtx: CallContext = approvedInChat
      ? { ...callCtx, deferShell: undefined, deferChanges: false, askUser: async () => true }
      : callCtx;
    const result = execute ? await execute() : await runCall(approvedCtx, call, config, step, signature);
    if (result.write) {
      writes.attempted += 1;
      if (result.landed) writes.succeeded += 1;
    }
    if (result.status === 'ok') signatures.set(signature, step);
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
      observation: stored,
      status: result.status,
      at: new Date(startedAt).toISOString(),
      toolMs: Date.now() - startedAt,
    });
  };

  /**
   * "Always allow" picked in the chat: the stored command is checked again now — the question kept
   * only its words, and what the grant names (the resolved program) is read off this computer, not
   * off the question. Who may still grant is read now too: without the hook (no longer the owner)
   * or without trust, the answer runs the command once.
   */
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
    // Handled once, whatever the answer: the held flow must not wait for a later answer to approve it.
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
    // Looked up by id: the handle the question was asked under may be numbered differently now.
    const handle = mcpIndex.handles.find((server) => server.serverId === pendingChange.serverId);
    if (!isShellApproved(lastResumed)) {
      sendLog('🔒 [Agent] the user did not approve the connector change');
      lastResumed.observation = declinedConnectorObservation(lastResumed.observation);
    } else if (
      !mcpRegistry || !handle?.tools.some((tool) => tool.name === pendingChange.name)
      // Re-read now: a change approved in the chat for a connector this person may no longer approve.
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
    const nextStep = scratch.length + 1;
    activeStep = nextStep;
    if (options.signal?.aborted) throw new FlowAbortError();
    if (remainingMs() <= 0) break;
    if (scratch.length > 0 && overTokenCeiling()) break;

    const mustFinish = turn === maxTurns || remainingMs() < MIN_TURN_BUDGET_MS || overTokenBudget();
    const askBudget = !mustFinish && !readOnly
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
      scratch,
      mustFinish,
      lean,
      mcpGrammar: mcpEnabled,
      scratchSlots,
      stalled: consecutiveErrors >= STALL_THRESHOLD || invalidTurns > 0,
      // Only worth saying when there is somewhere to put the work: pointing at `delegate` in a
      // run that cannot call it is an instruction the validator will reject.
      offload: observationCut && toolScope.delegate === true,
      allowAsk: canAsk,
      changeRules: mcpEnabled && changeTools,
      runtimeContext: changeTools ? renderRuntimeContext(ledger, RUNTIME_CONTEXT_MAX) : '',
      earlierActions,
      writesAllFailed: writesAllFailed(writes),
      userDataSources: mcpEnabled && userDataSources,
      plan,
      deliverable: [...deliverables.keys()],
      userMemory,
      batchGrammar,
      delegate: toolScope.delegate === true,
      ...(delegateBatch > MAX_BATCH_CALLS ? { delegateBatch } : {}),
      ...(reestimate ? { reestimate } : {}),
      ...(stepCap !== selfAssessedStepCap(lean) ? { stepCap } : {}),
      ...(readOnly ? { helper: true } : {}),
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
    // Fit the observations to what the cap has left AFTER the history decision above. They are
    // the only block that grows every turn, so they are the only one that can walk a prompt
    // that fitted on turn 1 off the end of the cap by turn 4.
    const previous = scratch.slice(-Math.min(lastBatchSize, scratch.length));
    // A BYOK full prompt is only ever sent to start a conversation over, so its steps take part of
    // the budget and leave the rest to the turns that follow (`byokBudgets().rebuild`) — but never
    // less than the last turn's results in full: they reached the model only in the delta a
    // rebuild replaces, and condensing them would leave it the head of pages it never read.
    const scratchCeiling = lean
      ? Math.min(byok.scratchTotal, Math.max(byok.rebuild, scratchRebuildCost(scratch, previous.length)))
      : SCRATCH_TOTAL_BUDGET;
    const scratchFit = scratchFitFor(
      providerUrl,
      buildTurnPrompt({ ...turnOptions, scratch: [], history: turnHistory }),
      scratchCeiling,
    );
    const promptOptions = { ...turnOptions, history: turnHistory, scratchFit };
    const basePrompt = buildTurnPrompt(promptOptions);
    const rulesNow: DeltaRuleState = {
      deliverable: [...deliverables.keys()],
      // Against what the delta carried, not the full prompt's slot: a browser delta holds a
      // 24,000-character observation whole, and telling it "trimmed" would be false.
      offload: deltaObservationCut && toolScope.delegate === true && !mustFinish && !planComplete(plan),
      runtimeContext: turnOptions.runtimeContext ?? '',
      planned: plan.steps.length > 0,
      // Latched once offered, so the notice is said the turn it opens and never again.
      reestimate: reestimateOffered ? reestimate || ruleState?.reestimate || 'offered' : '',
    };
    const notices = ruleState ? deltaRuleNotices(rulesNow, ruleState, nativeMode) : [];
    const ruleStateBefore: DeltaRuleState | null = ruleState;
    ruleState = rulesNow;
    // After a hold the live thread has already read the last observations — its reply to them was
    // the finish that was held — so it is sent the notice alone, not those observations again.
    const deltaParts = held
      ? buildHeldDeltaParts(held, plan, writesAllFailed(writes), hooks, notices, nativeMode)
      : previous.length > 0
        ? buildDeltaParts(previous, scratch.length, mustFinish, turnOptions.stalled, plan, writesAllFailed(writes), providerUrl, hooks, notices, nativeMode)
        : undefined;
    const transcript = session.transcript;
    // The last reply's native calls are answered one result each, in the model's order: each call
    // became one step (a skipped batch item keeps its position), and a held finish is answered by
    // the hold's notice. The rest of the delta is the message's text.
    const awaiting = nativeMode && transcript ? awaitingCalls(transcript) : [];
    // A finish held last turn whose hold is not said this turn (`mustFinish`): the delta's steps are
    // the ones that finish already answered, so they are not its result. It is told "not accepted,
    // finish now", and the delta goes as the text.
    const heldUnsaid = !held && heldFinish?.pending === true && awaiting.length === 1 && awaiting[0].name === 'finish';
    const callResults = deltaParts && awaiting.length > 0
      ? heldUnsaid ? heldFinishNotAccepted(awaiting[0]) : resultsForCalls(awaiting, deltaParts)
      : null;
    // Calls that cannot be answered one to one are never sent unanswered: the conversation starts over.
    const unanswerable = awaiting.length > 0 && callResults === null;
    let toolResults: readonly ByokToolResult[] = callResults ?? [];
    let sessionPrompt: string | undefined = deltaParts && (callResults && !heldUnsaid ? deltaParts.tail : joinDelta(deltaParts));
    // A BYOK conversation that would outgrow the budget is rebuilt into one full prompt: the
    // current rules, the newest steps whole and the older ones condensed — what a browser thread
    // that was lost gets, and what keeps every request within today's largest one. The rebuild is
    // text only, so it also starts a fresh native call history.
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
    }
    options.onProgress?.({ stage: 'thinking' });
    options.onTrace?.({ kind: 'thinking', turn: nextStep, provider: providerLabel });

    const decisionStartedAt = Date.now();
    let decision: AskJsonResult<AgentDecision>;
    try {
      decision = await askJson<AgentDecision>({
        basePrompt,
        // The rules and catalog the next run opens with too, so a key that caches only at a marked
        // boundary (Anthropic) reads them back instead of writing them again every run.
        ...(transcript ? { basePromptHead: turnPromptHeadLength(basePrompt, promptOptions) } : {}),
        sessionPrompt,
        session,
        providerUrl,
        deps,
        timeoutMs: turnTimeoutMs,
        validate: validateDecision(askGate),
        // Only a chat site makes files of its own; a BYOK endpoint keeps the generic rejection.
        noJsonError: isByokTargetUrl(providerUrl) ? undefined : siteMadeFileError,
        // A written answer without the finish JSON is the answer (`proseFinish.ts`), on every tier.
        implicitFinish: true,
        buildRepair: buildActionRepair({ ...turnOptions, history }, providerUrl),
        transcriptRepair: (error) => buildTranscriptRepair(error, nativeMode),
        ...(nativeMode ? { tools: functionSpecs, toolResults } : {}),
        onReject: (error, attempt, preview) => {
          sendLog(`↻ [Agent] turn ${turn}: response rejected (${error}) — asking again (${attempt}); reply: "${preview}"`);
          options.onTrace?.({ kind: 'stage', turn: nextStep, label: 'repairing' });
        },
        signal: options.signal,
      });
    } catch (err) {
      // The endpoint does not take tool calls (remembered by the wire layer for this URL and model):
      // the run goes on in JSON text, starting with this turn, from a conversation rebuilt in it.
      if (nativeMode && err instanceof ByokToolsUnsupported) {
        nativeMode = false;
        rebuildForEnvelope = true;
        ruleState = ruleStateBefore;
        sendLog(`🔧 [Agent] turn ${turn}: native tool calling off — ${providerLabel} does not take tool calls; asking again in JSON text`);
        turn--;
        continue;
      }
      // Refused for its size on a sized BYOK run: the same turn again, once, at today's sizes,
      // from a conversation rebuilt at them (the old one may be what did not fit).
      if (stepDownWindow(err, `turn ${turn}`)) {
        rebuildAfterStepDown = true;
        ruleState = ruleStateBefore;
        turn--;
        continue;
      }
      // Refused unsent because Gemini's cap fell under a prompt built for the larger one (the
      // picker showed the page signed out): build this turn again at the cap that holds now.
      if (rebuiltForCap || !geminiCapFellSince(capAtBuild, err)) throw err;
      rebuiltForCap = true;
      ruleState = ruleStateBefore;
      sendLog(`✂️ [Agent] turn ${turn}: ${providerLabel} takes only ${promptCapFor(providerUrl)} characters now — building the turn again`);
      turn--;
      continue;
    }
    const modelMs = Date.now() - decisionStartedAt;

    // Not after a hold: a model told "finish again if nothing can get it" may send the very finish
    // it sent before, and that is its answer, not a stale page. Were it stale, the held answer is
    // the same text either way.
    if (!lean && !heldFinish?.pending && decision.raw && decision.raw === lastRawDecision) {
      staleReads++;
      // Scaled with the ceiling, so a stray stale read late in a long run does not abort it and
      // discard everything gathered so far.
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
      // Its own stage, so the trace does not show it as a numbered repair attempt.
      options.onTrace?.({ kind: 'stage', turn: nextStep, label: 'repeated' });
      turn--;
      continue;
    }
    lastRawDecision = decision.raw;
    turnsUsed = turn;
    // Told once. Cleared only past the stale-read retry above, which re-asks the same turn.
    if (heldFinish) heldFinish.pending = false;

    if (!decision.ok || !decision.value) {
      // The last rejected reply never reaches `onReject`, and it is the one that ends the run — the
      // reply worth reading when a provider keeps answering in prose.
      if (decision.raw) sendLog(`✖ [Agent] turn ${turn}: gave up on the reply (${decision.error ?? 'invalid'}); reply: "${rejectedReplyPreview(decision.raw)}"`);
      // A held answer is still an answer: the exit below delivers it rather than failing the run.
      if (scratch.length === 0 && !heldFinish) {
        throw new AgentRunError(
          decision.reason ?? 'invalid_output',
          decision.error ?? 'The agent could not produce a valid action',
        );
      }
      // One unusable turn is not the end of a run that has gathered something and has steps left:
      // it is counted, the next turn carries the stall warning, and only a second in a row ends it
      // in synthesis. Nothing of the rejected reply is kept — not in the steps, and on BYOK not in
      // the conversation (`dropPending`) — so the next turn re-sends what this one could not use.
      invalidTurns += 1;
      if (noProgress(turn, mustFinish, 'no usable reply')) break;
      if (!mustFinish && scratch.length > 0 && invalidTurns < STALL_THRESHOLD) {
        sendLog(`↻ [Agent] turn ${turn}: no usable reply — going on to the next turn (${invalidTurns} in a row)`);
        // The notices this turn's delta carried never reached a BYOK conversation: say them again.
        ruleState = ruleStateBefore;
        // Nor did a held notice: told again next turn. Without it the next delta would be the
        // observations the held finish already answered, and the hold's extra try would be lost.
        if (held && heldFinish) heldFinish.pending = true;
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
    // Read once, from the first action of this invocation, before any tool result is in the prompt.
    // A resume does not ask for it again (the prompt only asks while the plan is empty), and must
    // not be made to: by then the prompt holds tool results that may carry injected text. What the
    // user's own answer allows beyond it is decided in the gate (`decideAction`), from the answer.
    if (intentOpen) {
      intentOpen = false;
      if (action.intent) {
        intent = action.intent;
        options.onIntent?.(action.intent);
        sendLog(`🎯 [Agent] intent: change [${action.intent.change.join(', ')}], content ${action.intent.content}`);
      }
    }
    // The ceiling is negotiated on the first action, and only upward. An explicit `maxTurns`
    // (`pinnedMaxTurns`) disables it: a caller that asked for N steps gets N. A later
    // `steps_needed` is ignored — a run that can raise its own limit whenever it likes has no
    // limit — except BYOK's one re-estimate below, offered by the engine, never asked for.
    if (budgetSettled === false && !mustFinish) {
      budgetSettled = true;
      if (pinnedMaxTurns === undefined) {
        // The validators read `steps_needed` at the widest tier's cap; clamped to this run's here,
        // before it is logged or compared, so the log says the limit that actually applies.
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

    if (action.action === 'deliver') {
      const answer = deliverables.get(action.from ?? 0) ?? '';
      // The validator only lets through a step that was in the map, so an empty answer here can
      // only mean a bug. Falling through to synthesis is better than shipping a blank reply.
      if (answer) {
        sendLog(`📤 [Agent] delivering step ${action.from} verbatim (${answer.length} chars)`);
        // "deliver" is only legal when that step already answers the goal, so it is complete by definition.
        return answered(action.title ?? '', answer, turn, COMPLETE);
      }
      // Leave the loop for synthesis; carrying on would run "deliver" below as a tool call.
      sendLog(`⚠️ [Agent] deliver named step ${action.from} but no text was kept — synthesizing instead`);
      break;
    }

    if (action.action === 'finish') {
      if (action.implicit) {
        // Prose cannot say "not done", so it is never held. A run that was held already said the
        // goal is not done; prose after that does not take it back.
        const content = action.content ?? '';
        sendLog(`📝 [Agent] turn ${turn}: prose reply taken as the answer (${content.length} chars)`);
        const completion = heldFinish !== null
          ? finishCompletion(false, heldFinish.missing || undefined, mustFinish)
          : finishCompletion(undefined, undefined, mustFinish);
        return answered(action.title ?? '', content, turn, completion);
      }
      // Held only while there is room to act on it: this turn plus at least one more that is not
      // the forced last one. Never for a helper — its parent judges the findings and is told below
      // when they are incomplete. Once per run, and once more only after a step since that hold
      // worked and was not a `tool_help` look-up: a "not done" with nothing new was said on
      // purpose, one after new work may rest on a false premise.
      const canHold = !readOnly && !mustFinish && maxTurns - turn >= 2
        && (heldFinish === null || (holds < MAX_HOLDS_PER_RUN && progressSteps > heldFinish.progress));
      // A hold is a turn with no step taken: counted, and none once the run has stopped moving.
      if (action.done === false && canHold && !noProgress(turn, mustFinish, 'the finish said not done')) {
        holds += 1;
        heldFinish = {
          title: action.title ?? '', content: action.content ?? '', missing: action.missing ?? '',
          steps: scratch.length, progress: progressSteps, pending: true,
        };
        sendLog(`⏸️ [Agent] turn ${turn}: finish held — the model says the goal is not done${action.missing ? ` (${action.missing})` : ''}`);
        // No detail: `missing` is often absent, and the row must read whole without it. What is
        // missing reaches the user in the answer's own notice if the run still ends short.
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
      });
      options.onTrace?.({ kind: 'question', question, ...(choices ? { choices } : {}) });
      return { kind: 'question', question, ...(choices ? { choices } : {}), toolCalls, turns: turn, ...evidenceOut() };
    }

    const calls: BatchCall[] = action.action === 'call_tools' ? action.calls : [action];
    // A batch item that does not run keeps its position: every item the model wrote is one step.
    const skipped = new Map((action.action === 'call_tools' ? action.skipped ?? [] : []).map((item) => [item.index, item]));
    const items: Array<BatchCall | SkippedCall> = [];
    for (let position = 0, next = 0; position < calls.length + skipped.size; position++) {
      items.push(skipped.get(position) ?? calls[next++]);
    }
    const isSkipped = (item: BatchCall | SkippedCall): item is SkippedCall => !('action' in item);
    const batched = items.length > 1;
    // A batch with a change runs one call at a time, in the model's order (`BatchAction.sequential`).
    const sequential = batched && action.action === 'call_tools' && action.sequential === true;
    const changeCalls = new Set<BatchCall>(action.action === 'call_tools' && action.changes
      ? action.calls.filter((_call, index) => action.changes?.[index] === true)
      : []);
    const firstStep = scratch.length + 1;
    /**
     * A `tool_help` of this turn gave its step back: the turn is refunded once, however many there
     * were — and only when the turn ran nothing else.
     */
    let helpRefund = false;
    if (batched) {
      const notRun = skipped.size > 0 ? ` (${skipped.size} not run)` : '';
      sendLog(`🧺 [Agent] turn ${turn}: ${calls.length} calls ${sequential ? 'in order' : 'at once'}${notRun} — ${calls.map((call) => planCall(call, providerUrl, researchDepth()).label).join(', ')}`);
    }

    /**
     * A batch item the validator set aside: filed as a failed step under the name the model wrote,
     * never executed — no tool call, no repeat-guard entry, no write. Its row and its observation
     * read like any failed call's, so the model sees which call failed and why.
     */
    const skipCall = (item: SkippedCall, step: number, config: Record<string, string> = {}): CallResult => {
      const thought = step === firstStep ? action.thought : '';
      const written = step === firstStep ? action.doing : undefined;
      const titled = written && !(options.rejectLatinDoing && !NON_LATIN_LETTER.test(written)) ? { doing: written } : {};
      const observation = `ERROR: ${item.error}`;
      options.onTrace?.({ kind: 'tool', turn: step, tool: item.tool, config, ...(thought ? { thought } : {}), ...titled });
      sendLog(`⏭️ [Agent] turn ${turn} · step ${step}: ${item.tool} not run — ${maskSecrets(item.error, true)}`);
      options.onTrace?.({ kind: 'observation', turn: step, tool: item.tool, status: 'error', preview: truncate(observation, 200) });
      return { label: item.tool, config, thought, ...titled, observation, status: 'error', startedAt: Date.now(), ms: 0 };
    };

    /**
     * One call, from the repeat guard to its observation. Everything the model or the UI numbers
     * uses `step` — the scratch entry the result is filed under — so the calls of a batch each get
     * their own row, their own repeat-guard reference and their own `deliver` number.
     */
    const executeCall = async (call: BatchCall, step: number): Promise<CallResult> => {
      const { label: toolLabel, config: recordConfig } = planCall(call, providerUrl, researchDepth());
      noteDepth(recordConfig);
      const signature = callSignature(toolLabel, recordConfig);
      const repeatedAt = signatures.get(signature);
      if (repeatedAt === undefined) signatures.set(signature, step);
      const thought = step === firstStep ? action.thought : '';
      // A title written for the whole batch goes where its thought goes.
      const written = call.doing ?? (step === firstStep ? action.doing : undefined);
      const titled = written && !(options.rejectLatinDoing && !NON_LATIN_LETTER.test(written)) ? { doing: written } : {};
      const startedAt = Date.now();

      toolCalls++;
      const serverName = call.action === 'call_mcp' ? findMcpServer(mcpIndex, call.server)?.serverName : undefined;
      options.onProgress?.(toolProgress(toolLabel, recordConfig, serverName));
      options.onTrace?.({ kind: 'tool', turn: step, tool: toolLabel, config: recordConfig, ...(thought ? { thought } : {}), ...titled });
      // Masked: `sendLog` appends to yobi.log in plaintext, and a shell command is the one config
      // that routinely carries a token (`curl -H "Authorization: ..."`, `gh auth token`).
      sendLog(`🤖 [Agent] turn ${turn}${batched ? ` · step ${step}` : ''}: ${toolLabel} ${maskSecrets(JSON.stringify(recordConfig), true)}`);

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
      if (call.action !== 'call_mcp' && isHelpTool(call.tool ?? '')) {
        // Connector tools first: a tier-1 brief is the only entry the model saw for them, so
        // `tool_help` has to be able to expand one. Falls through to the built-in catalog when the
        // name is not a connector tool, so one call answers either kind.
        if (helpCalls >= MAX_HELP_CALLS_PER_RUN) {
          return settle(`ERROR: no "${AGENT_HELP_TOOL}" look-ups left this run (limit ${MAX_HELP_CALLS_PER_RUN}). Act with the tools you already have, or finish.`, 'error');
        }
        helpCalls += 1;
        // Give the step back — but not on the last turn, where a look-up cannot be acted on
        // anyway, so a free one would only buy the run a turn it did not earn. The turn is given
        // back once after the calls, however many look-ups it held (a batch of three is one turn),
        // and not at all when another call ran beside them.
        if (!mustFinish) {
          helpRefund = true;
          toolCalls -= 1;
        }
        const wanted = recordConfig.tool ?? '';
        // Three granularities, one tool: `<server>:<tool>`, a bare server handle (the summary
        // and the catalog tails both send the model here with one), and finally a built-in
        // name. The server listing is budgeted like any other observation, because a 78-tool
        // server does not fit a browser provider's 3,500 characters either.
        const help = (mcpEnabled ? describeMcpTool(mcpIndex, wanted) : null)
          ?? (mcpEnabled ? describeMcpServer(mcpIndex, wanted, observationLimit) : null)
          ?? describeToolSpec(wanted, toolScope);
        return settle(help, help.startsWith('ERROR:') ? 'error' : 'ok');
      }

      // Reading officecli's own design guide is a look-up, like tool_help: its pages give their steps
      // back (a model can spend 5 of its 8 steps on the four pages of the word skill and run
      // out before writing a line). Capped, and not on the last turn, where it could not be acted on.
      if (!batched && !mustFinish && call.action === 'call_mcp' && officeServer !== undefined
        && recordConfig.server === officeServer && readsOfficeSkill(recordConfig.arguments)
        && skillReads < MAX_SKILL_READS_PER_RUN) {
        skillReads += 1;
        maxTurns += 1;
        toolCalls -= 1;
      }
      if (!batched || sequential) activeStep = step;
      const outcome = await runCall(callCtx, call, recordConfig, step, signature);
      if (outcome.deferred) {
        // Nothing ran, so nothing is counted, and the repeat guard must not remember a call that
        // has not happened: approving it later is what runs it.
        toolCalls--;
        signatures.delete(signature);
        return {
          label: toolLabel, config: recordConfig, thought, ...titled, observation: '', status: 'ok', startedAt, ms: 0, deferred: outcome.deferred,
        };
      }
      if (outcome.write) {
        writes.attempted += 1;
        if (outcome.landed) writes.succeeded += 1;
      }
      // Held back only until something was looked at: the same call must be allowed through once it has.
      if (outcome.transientBlock) signatures.delete(signature);
      // Failed reads too: the change may be exactly what makes the read work now (a restored page).
      if (!outcome.write) readsBeforeChange.add(signature);
      // A change that landed makes every earlier read stale: re-reading is how the change gets
      // checked, not a repeat.
      if (outcome.landed) {
        for (const read of readsBeforeChange) signatures.delete(read);
        readsBeforeChange.clear();
      }
      return {
        ...settle(outcome.observation, outcome.status, outcome.research),
        ...(outcome.write ? { write: true, landed: outcome.landed } : {}),
        ...(outcome.answer ? { answer: outcome.answer } : {}),
        ...(outcome.partial ? { partial: true } : {}),
        ...(outcome.foreign ? { foreign: true } : {}),
        ...(outcome.unsourced ? { unsourced: true } : {}),
      };
    };

    // A skipped item waits on nothing: a resource of its own settles it at once, in its position.
    const resources = items.map((item, index) => (isSkipped(item) ? `skipped:${index}` : batchResource(item, mcpIndex)));
    const llmCalls = resources.filter((resource) => resource === 'llm').length;
    // Looked up only for a batch with model-backed calls: nothing else queues on the model.
    const llmWidth = batched && !sequential && llmCalls > 0 ? llmConcurrency(providerUrl, isDelegateOnly(calls)) : 1;
    helperBudgetMs = helperShareMs(remainingMs(), subtaskCapMs, llmCalls, llmWidth, MIN_TURN_BUDGET_MS);
    /**
     * A batch with a change, one call after another in the model's order: one confirmation at a
     * time, and a read before a change is in the ledger when the gate checks it. A change that did
     * not happen (failed, held back, declined) stops the changes after it — they often build on it
     * (make the folder, then move the file into it), and a declined one must not be followed by the
     * next dialog. The reads still run.
     */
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
    // Only a turn of nothing but look-ups is given back: a read or a change riding along did real
    // work, and refunding its turn would let a run buy a working turn with every look-up.
    if (helpRefund && calls.every((call) => call.action !== 'call_mcp' && isHelpTool(call.tool ?? ''))) maxTurns += 1;

    /**
     * Files results in the order the model wrote the calls, whatever order they finished in: the
     * step numbers it will name next turn, the checkpoint and the delta all have to agree.
     */
    const fileResults = (filed: readonly CallResult[]): void => {
      filed.forEach((result, index) => {
        const step = firstStep + index;
        const stored = truncate(result.observation, observationLimit);
        const forDelta = truncate(result.observation, deltaObservationLimit);
        // Recorded BEFORE truncation, and only for a tool whose output is a finished answer. The
        // step number matches the one `renderScratch` prints, which is what the model names.
        // A research answer is kept without its SOURCES and fields lines: those are for the model.
        // One in another language than the user's is not deliverable: `deliver` would hand it over as is.
        if (result.status === 'ok' && isDeliverableSkill(result.label) && result.observation.trim() && !result.foreign) {
          deliverables.set(step, result.answer ?? result.observation);
        }
        const answeredTool = result.status === 'ok' ? connectorToolCalled(result.label, result.config) : undefined;
        if (answeredTool) workingTools.add(answeredTool);
        scratch.push({
          thought: result.thought,
          tool: result.label,
          config: result.config,
          observation: stored,
          ...(forDelta === stored ? {} : { deltaObservation: forDelta }),
        });
        const helped = helperSteps.get(step);
        options.onTurn?.({
          index: step,
          turn,
          thought: result.thought,
          ...(result.doing ? { doing: result.doing } : {}),
          ...(helped ? { helperSteps: helped } : {}),
          tool: result.label,
          config: result.config,
          observation: stored,
          status: result.status,
          at: new Date(result.startedAt).toISOString(),
          ...(index === 0 ? { modelMs } : {}),
          toolMs: result.ms,
          ...(result.research ? { research: result.research } : {}),
        });
      });
    };

    // Only the last call of a batch may ask (the validator puts it there), so the calls before it
    // are filed first and the question is the run's last step — the one a resume reads.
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
          // The flow itself waits on the run, not on the question the model reads back.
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
        ...(deferredAt === 0 ? { modelMs } : {}),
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
    // A look-up is neither: `tool_help` is free discovery with its own per-run cap.
    if (worked > 0) idleTurns = 0;
    else if (!results.every((result) => isHelpTool(result.label)) && noProgress(turn, mustFinish, 'every call failed')) break;

    if (answersAsResearched(results[0], {
      batched,
      readOnly,
      prefsReshape: options.prefsReshapeAnswers === true,
      firstCall: firstStep === 1,
      changesSomething: (intent?.change.length ?? 0) > 0,
      planItems: plan.steps.length,
      skillLoaded: (builtinCtx.skills?.loaded.length ?? 0) > 0,
    })) {
      sendLog(`📤 [Agent] research step ${firstStep} answers the goal as written — no rewrite turn`);
      // No "content" of the model's follows, so the memory lines it wrote on the call end the answer
      // instead: the caller settles them exactly as it would a finish's.
      const memoryLines = action.action === 'call_tool' ? action.memory : undefined;
      const answer = results[0].answer ?? '';
      return answered('', memoryLines ? `${answer}\n\n${memoryLines}` : answer, turn, COMPLETE);
    }
  }

  if (heldFinish && scratch.length === heldFinish.steps) {
    // Nothing was gathered after the hold, so a synthesis could only rewrite this answer from the
    // same evidence — a round trip for nothing. It is delivered as the model left it: not done.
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
    writesAllFailed(writes), renderActionLines(ledger.actions, 8), userMemory, chat, answerLanguage, readOnly, options.signal,
  );
  let final: FinalAnswer;
  try {
    final = await synthesize(byok.synthScratch);
  } catch (err) {
    // The synthesis is a request of its own: refused for its size, it is asked once more at
    // today's synthesis budget. Only on BYOK, and only from a budget above today's.
    const todaySynth = byokBudgets().synthScratch;
    if (!lean || byok.synthScratch <= todaySynth || !isContextOverflowError(err)) throw err;
    sendLog(`📉 [Agent] synthesis did not fit the model's window at ${byok.synthScratch} characters — asking again at ${todaySynth}`);
    final = await synthesize(todaySynth);
  }
  // A run stopped for going nowhere is cut short whatever the synthesis claims: it never got there.
  return answered(final.title, final.content, turnsUsed, synthesisCompletion(stoppedIdle ? false : final.done, final.missing));
}
