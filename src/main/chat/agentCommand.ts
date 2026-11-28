import type { BrowserWindow } from 'electron';
import { ANY_PAGE_CONNECTOR_IDS, BUILTIN_LYRICS_SERVER_ID, BUILTIN_TRANSLATE_SERVER_ID, readsAnyPage } from '../../shared/builtinConnectors';
import type { LinkSiteFilter } from '../../shared/linkRecognition';
import { BUILTIN_AGENT_COMMAND, IPC } from '../../shared/types';
import type {
  AgentCommandResult,
  AgentPendingFlow,
  AgentRunState,
  BotPlatform,
  AgentTraceEvent,
  AgentTracePayload,
  AgentTurnRecord,
  BotPageForward,
  FlowDefinition,
} from '../../shared/types';
import { conversationFlowRefs } from '../flow/flowEdit';
import { pickConversationTitle } from '../../shared/conversationTitle';
import { attachmentMetaNames } from '../../shared/conversationDoc';
import { compactPreview } from '../../shared/textBudget';
import { listOutputFiles } from '../files';
import { deliverCommandResultToTempChat, saveCommandOutput } from './commandOutput';
import { keptAttachmentPaths } from './turnAttachments';
import { lyricsTranslationIntent } from '../../shared/lyricsTranslation';
import { lyricsCommandInput, naturalLyricsInput } from '../../shared/lyricsInput';
import { runUrlShortcut } from './urlShortcut';
import { resolveAnalysisTarget } from '../linkAnalysis';
import { currentLinkSiteFilter } from '../linkRecognition';
import { botPageAnalyzeLinkOf, pageForwardOf, readBotRunPage } from '../pageRead/botPageLink';
import { pageForwardMessage } from '../botChat/pageForward';
import { getTempChatConversation, isTempChatMode } from '../tempChat';
import { sendLog, sendToRenderer } from '../helpers';
import { buildCombinedPromptFromPrefs, localizeUserFacingError, t } from '../i18n';
import { agentPromptPrefs, agentRunIsOwner, prefsReshapeAnswers, renderAgentPrefsBlock } from './agentPrefs';
import { getProviderLabel } from '../providers';
import { getByokContextTokensForUrl } from '../providers/byokModelLimits';
import { runAgent } from '../flow/agent/agentEngine';
import { sendBuildEvent } from '../flow/flowBuildBroadcast';
// Straight from the pure module, not the engine's barrel: delivery needs the fact, not the loop.
import { withWriteFailureNotice, writesAllFailed } from '../flow/agent/writeOutcome';
import { buildActionFooter, withActionFooter } from '../flow/agent/actionOutcome';
import { completionNotice, withCompletionNotice } from '../flow/agent/completion';
import { extractRecapLine } from './recapLine';
import { withSourcesSection } from '../flow/agent/agentCitations';
import { knowledgeEntriesFor, knowledgeOnlyBases, knowledgeOnlyRules } from '../flow/agent/agentKnowledge';
import { agentRecapBlock } from './recapPrompt';
import { currentRecap } from '../../shared/recap';
import { researchLabel } from '../../shared/researchIntent';
import { mergeSnapshots } from '../flow/agent/evidenceLedger';
import type { ActionRecord, EvidenceSnapshot } from '../flow/agent/evidenceLedger';
import type { GoalIntent } from '../flow/agent/actionGate';
import type { Fact } from '../flow/agent/toolContracts';
import { loadConversation } from './conversationStore';
import {
  AgentRunError, AgentScopeError, BOT_TOOL_SCOPE, FULL_TOOL_SCOPE, isAllowedTool, isWebTool, withDocumentCapability,
  withHotelReviewCapability, knowledgeOnlyScope, withKnowledgeCapability, withPictureCapability, withWebCapability,
} from '../flow/agent/agentTools';
import { agentDocumentKeeper, agentFileExporter, runDocuments } from './agentDocuments';
import { attachedFileNames, isOfficeAttachment, modelUploads, officeWorkingCopies } from './agentWorkingCopies';
import { isBuiltinTool } from '../flow/agent/agentBuiltins';
import type { AgentBuiltinTool, FlowSaveRequest } from '../flow/agent/agentBuiltins';
import type { AgentToolScope } from '../flow/agent/agentTools';
import type { AgentRunFailure, AgentScopeFailure } from '../flow/agent/agentTools';
import { buildAgentConfirm, connectorApprovalText, shellApprovalText } from './agentConfirm';
import { addTrustedShellCommands, trustedShellCommands } from './trustedCommands';
import { flowApprovalText } from './flowApprovalText';
import { botRunRecipients } from '../flow/botRecipientDirectory';
import { choiceAsStored, numberedQuestion } from '../flow/agent/shellApproval';
import { measureTokens } from '../tokenMeter';
import type { TokenUsage } from '../../shared/tokenEstimate';
import type { AgentProgress, McpConfirmRequest, ShellConfirmRequest } from '../flow/agent/agentEngine';
import {
  deleteRunState, isBotRun, loadRunState, readRunConnectors, registerRun, saveRunState, unregisterRun,
} from '../flow/agent/agentRunStore';
import { publicWebOnlyIf } from '../net/publicWebScope';
import type { CommandOrigin } from './commandOrigin';
import type { FlowManager } from '../flow';
import type { MemoryNote } from '../../shared/userMemory';
import type { AgentMemoryContext } from './agentMemory';
import { agentMemoryBlock, resolveAgentMemory, settleAgentMemory } from './agentMemory';
import { noteRunOutcome, runInMetricDomain } from '../llmMeter';
import { agentRunMetricOutcome } from './agentRunMetrics';
import { busyUntilSettled, markConversationBusy } from '../conversationBusy';
import { conversationIdAt, resolveConversationPath } from '../conversationIndex';
import { config } from '../config';
import { languageForLocale } from '../../shared/localeLanguage';
import { answerScript } from '../../shared/answerLanguage';
import { agentPictureDrawer, agentPictureKeeper, runPictures } from './agentPictures';

type Strings = Record<string, string>;

const SCOPE_ERROR_KEYS: Record<AgentScopeFailure, string> = {
  'not-connected': 'mcp.command.notConnected',
  'no-room': 'mcp.command.noRoom',
};

/** The model's rejected JSON is not something a person can act on, so it never reaches one. */
const RUN_ERROR_KEYS: Record<AgentRunFailure, string> = {
  invalid_output: 'agent.error.incomplete',
  step_limit: 'agent.error.stepLimit',
  stale_provider: 'agent.error.staleProvider',
};

/**
 * What a failed run tells the user — the chat toast, the trace and bot replies alike. The engine's
 * English stays in the log line and in the run file's `errorDetail`.
 */
function agentFailureText(err: unknown, strings: Strings, command: string, providerUrl: string): string {
  if (err instanceof AgentScopeError) return t(strings, SCOPE_ERROR_KEYS[err.reason], { command });
  if (err instanceof AgentRunError) {
    return t(strings, RUN_ERROR_KEYS[err.reason], { provider: err.provider || getProviderLabel(providerUrl) });
  }
  return localizeUserFacingError(err instanceof Error ? err.message : String(err), strings);
}

export interface AgentRunDeps {
  flowManager?: FlowManager;
  getMainWin: () => BrowserWindow | null;
}

/** What a caller sees of a run as it goes: the app's trace events, and the progress line with what it names. */
export interface AgentRunWatch {
  trace: (event: AgentTraceEvent) => void;
  progress: (progress: AgentProgress, text: string) => void;
}

export interface AgentRunRequest {
  state: AgentRunState;
  resumeFrom?: AgentTurnRecord[];
  strings: Strings;
  deliveredPrompt?: string;
  origin?: CommandOrigin;
  /** A bot's model command: the message asks for that model, so no page goes out without it. */
  modelNamed?: boolean;
  onProgressText?: (text: string) => void;
  /** Every trace event and progress line of the run, for a bot's step-by-step status (`botChat/runProgress.ts`). */
  watch?: AgentRunWatch;
  /** Narrower than this origin's default. Widening it here is not possible — `withWebCapability`
   * still applies on top, so the composer's switch cannot be talked around by a caller. */
  toolScope?: AgentToolScope;
  /** Who is asking, for the memory: a bot caller says whether this is the user's own private chat. */
  memory?: AgentMemoryContext;
  /** A Maps link with a question is answered from its reviews, not the tool loop. Only for a caller
   * whose tools are read-only lookups, so the words around the link cannot be a task. */
  linkQuestions?: boolean;
  /** Only these MCP servers exist for the run (a bot account's per-connector grants). */
  allowedMcpServerIds?: readonly string[];
  /** These never do (the Yobi connector for a bot account without `manage`). */
  deniedMcpServerIds?: readonly string[];
  /**
   * A bot account holding the shell grant: each shell command is put to it as a question in the
   * chat and runs when the answer approves it. Without this a bot run never runs one.
   */
  shellInChat?: boolean;
  /**
   * With `shellInChat`, the owner's own chat: commands on the desktop "always allow" list run
   * without the question, and a question about a command the check can vouch for offers "always
   * allow" too, adding to that same list.
   */
  shellTrustInChat?: boolean;
  /**
   * The owner in their own private bot chat: a connector change is put to them as a question in the
   * chat and made when the answer approves it. Without this a bot run's changes are refused. A list
   * puts only those connectors' changes to them (the Yobi connector, for anyone else with `manage`).
   */
  connectorChangesInChat?: true | readonly string[];
  /**
   * A bot admin in their own private chat (the owner, or a Telegram admin-grant holder): the scope
   * carries the flow builders, and a flow they build or change is put to them as a question in the
   * chat and saved when the answer approves it. "Me" in a recipient is `requester`.
   */
  flowsInChat?: { owner: boolean; requester: { platform: BotPlatform; userId: string } };
  /** Name prefix for the file the answer starts when there is no conversation yet (a bot chat's). */
  fileLabel?: string;
}

export interface AgentRunOutcome extends AgentCommandResult {
  inlineLyrics?: true;
  answer?: string;
  title?: string;
  /** What the answer changed in the user's memory; a bot appends these to its message. */
  memoryNotes?: MemoryNote[];
  /** The question asks to approve a shell command or a connector change: a bot sends it word for word (see `BotBuiltinRunResult.verbatim`). */
  shellApproval?: boolean;
  /** Pictures `draw_image` drew for the answer, in the chat media folder; a bot sends them as photos. */
  files?: string[];
  /** Files `export_file` made for the answer, in the chat media folder; a bot sends them as files. */
  documents?: string[];
  /** The answer is a page forwarded as it stands: where it came from, and the site's own media for it. */
  pageForward?: BotPageForward;
  /** A Maps place's photos, in the chat media folder; a bot sends them as an album before the answer. */
  leadPhotos?: string[];
}

function summarizeGoal(goal: string): string {
  return compactPreview(goal, 96);
}

const BUILTIN_PROGRESS_KEYS: Record<AgentBuiltinTool, string> = {
  assess_flow: 'agent.progress.assessFlow',
  build_flow: 'agent.progress.buildFlow',
  edit_flow: 'agent.progress.editFlow',
  run_flow: 'agent.progress.runFlow',
  delegate: 'agent.progress.delegate',
  draw_image: 'agent.progress.drawImage',
  agoda_reviews: 'agent.progress.agodaReviews',
  export_file: 'agent.progress.exportFile',
  use_skill: 'agent.progress.useSkill',
  movie_info: 'agent.progress.movieInfo',
  price_search: 'agent.progress.priceSearch',
  ai_usage: 'agent.progress.aiUsage',
  kb_search: 'agent.progress.kbSearch',
};

/**
 * The line a bot's progress message and the app's queue show. It names what the user would call
 * the tool — the skill's translated name, the connector's own name — never an id like `research`
 * or `mcp:notion-search`.
 */
export function progressText(progress: AgentProgress, strings: Strings): string {
  if (progress.stage === 'connecting') return t(strings, 'agent.progress.connecting', { server: progress.server });
  if (progress.stage !== 'tool') return t(strings, 'agent.progress.thinking');
  if (progress.server) return t(strings, 'agent.progress.tool', { tool: progress.server });
  if (isBuiltinTool(progress.tool)) return t(strings, BUILTIN_PROGRESS_KEYS[progress.tool]);
  if (!isAllowedTool(progress.tool)) return t(strings, 'agent.progress.connector');
  const research = progress.tool === 'research' ? researchLabel(progress.depth, (key) => t(strings, key)) : null;
  return t(strings, 'agent.progress.tool', { tool: research ?? t(strings, `flow.skill.${progress.tool}`) });
}

/** How far back a conversation's earlier runs are read for what they really did. */
const PRIOR_RUNS_LIMIT = 8;

function snapshotOf(run: AgentRunState, withObservations: boolean): EvidenceSnapshot {
  return {
    facts: (run.evidence?.facts ?? []) as Fact[],
    actions: (run.evidence?.actions ?? []) as unknown as ActionRecord[],
    ...(withObservations
      ? {
          observations: run.turns
            .filter((turn) => turn.status === 'ok' && turn.observation)
            .map((turn) => `${JSON.stringify(turn.config)}\n${turn.observation}`),
        }
      : {}),
  };
}

interface PriorRuns {
  runs: AgentRunState[];
  userWords: string;
}

/**
 * The earlier runs of this conversation, read from their run files rather than from the answers
 * written about them. A temporary chat keeps no run files, so it has none to offer.
 */
async function loadPriorRuns(state: AgentRunState): Promise<PriorRuns> {
  if (!state.conversationPath || isTempChatMode()) return { runs: [], userWords: '' };
  const doc = (await loadConversation(state.conversationPath))?.doc;
  const runIds = [...new Set((doc?.turns ?? [])
    .map((turn) => turn.meta.r)
    .filter((id): id is string => Boolean(id) && id !== state.runId))].slice(-PRIOR_RUNS_LIMIT);
  const runs = await Promise.all(runIds.map((id) => loadRunState(id).catch(() => null)));
  return {
    runs: runs.filter((run): run is AgentRunState => run !== null),
    userWords: (doc?.turns ?? []).map((turn) => turn.prompt).join('\n'),
  };
}

/** Where the conversation stood before this run, for the recap rule; a temporary chat is read from memory. */
async function conversationRecap(state: AgentRunState, origin: CommandOrigin): Promise<string | undefined> {
  const doc = isEphemeralDelivery(origin)
    ? await getTempChatConversation()
    : state.conversationPath ? (await loadConversation(state.conversationPath))?.doc : null;
  return doc ? currentRecap(doc)?.text : undefined;
}

function priorEvidenceOf(prior: PriorRuns, state: AgentRunState, resuming: boolean): EvidenceSnapshot | undefined {
  const snapshots: EvidenceSnapshot[] = prior.runs.map((run) => snapshotOf(run, true));
  if (prior.userWords) snapshots.push({ facts: [], actions: [], userWords: prior.userWords });
  if (resuming && state.evidence) snapshots.push(snapshotOf(state, false));
  return snapshots.length > 0 ? mergeSnapshots(snapshots) : undefined;
}

interface DeliverArgs {
  displayText?: string;
  providerName?: string;
  prompt: string;
  title: string;
  answer: string;
  resolvedTarget: string;
  strings: Strings;
  origin: CommandOrigin;
  /** The slash command the turn is badged with — `agent`, or the MCP server's own command. */
  command: string;
  conversationPath?: string;
  usage?: TokenUsage;
  attachments?: string[];
  /** Links the saved turn back to its run file, so the chat can reopen the trace on demand. */
  runId?: string;
  /** The run's last step title, shown closed over that trace. */
  stepTitle?: string;
  choices?: string[];
  memoryNotes?: MemoryNote[];
  /** The turn's recap line as `recapFor` resolves it; undefined keeps the previous recap. */
  recap?: string;
  fileLabel?: string;
  /** `Date.now()` when this run (or its resumption) started, for the turn's duration. */
  startedAt?: number;
  /** Pictures shown under the answer (the turn's `mv`) and returned for a bot to send. */
  pictures?: string[];
  /** Files made for the answer (the turn's `fl`) and returned for a bot to send. */
  documents?: string[];
  /** A Maps place's photos: shown with the answer (the turn's `mv`) and returned for a bot to send first. */
  leadPhotos?: string[];
}

/**
 * Temporary chat writes nothing down, run files included; shared by delivery and the run's bookkeeping.
 */
function isEphemeralDelivery(origin: CommandOrigin): boolean {
  return origin === 'app' && isTempChatMode();
}

async function deliverResult(args: DeliverArgs): Promise<AgentRunOutcome> {
  const {
    prompt, title, answer, resolvedTarget, strings, origin, command,
    conversationPath, usage, attachments, runId, stepTitle, choices, memoryNotes, recap, fileLabel, startedAt, pictures, documents,
    leadPhotos, displayText,
  } = args;
  const conversationTitle = pickConversationTitle({ resolved: title, prompt });
  const shown = [...(leadPhotos ?? []), ...(pictures ?? [])];
  const drawn = {
    ...(displayText ? { displayText } : {}),
    ...(shown.length > 0 ? { chatMedia: shown } : {}),
    ...(documents?.length ? { files: documents } : {}),
  };
  const sent = {
    ...(displayText && !pictures?.length && !documents?.length && !leadPhotos?.length && !memoryNotes?.length ? { inlineLyrics: true as const } : {}),
    ...(pictures?.length ? { files: pictures } : {}),
    ...(documents?.length ? { documents } : {}),
    ...(leadPhotos?.length ? { leadPhotos } : {}),
  };
  const attached = attachmentMetaNames(attachments ?? []);
  const attachmentFiles = await keptAttachmentPaths(attachments ?? [], isEphemeralDelivery(origin));
  const markdownOptions = {
    prompt,
    turnMeta: {
      c: command,
      ...(attached.length > 0 ? { a: attached } : {}),
      ...(runId ? { r: runId } : {}),
      ...(choices?.length ? { ch: choices.map(choiceAsStored) } : {}),
      ...(memoryNotes?.length ? { mem: memoryNotes } : {}),
    },
    response: answer,
    title: conversationTitle,
    provider: args.providerName ?? getProviderLabel(resolvedTarget),
    providerLabel: strings['md.provider'] ?? 'Provider',
    promptLabel: strings['md.prompt'] ?? 'Prompt',
    responseLabel: strings['md.response'] ?? 'Response',
    timestampLabel: strings['md.timestamp'] ?? 'Time',
  };

  if (isEphemeralDelivery(origin)) {
    deliverCommandResultToTempChat({
      markdownOptions,
      prompt,
      response: answer,
      providerLabel: markdownOptions.provider,
      command,
      ...(attachments?.length ? { attachments, attachmentFiles } : {}),
      ...(usage ? { usage } : {}),
      ...(runId ? { runId } : {}),
      ...(stepTitle ? { stepTitle } : {}),
      ...(choices?.length ? { choices } : {}),
      ...(memoryNotes?.length ? { memoryNotes } : {}),
      ...(recap !== undefined ? { recap } : {}),
      ...(startedAt !== undefined ? { startedAt } : {}),
      ...drawn,
    });
    return { success: true, answer: displayText ?? answer, title: conversationTitle, ...(memoryNotes?.length ? { memoryNotes } : {}), ...sent };
  }

  const filePath = await saveCommandOutput({
    conversationPath,
    markdownOptions,
    prompt: markdownOptions.prompt,
    response: markdownOptions.response,
    providerLabel: markdownOptions.provider,
    command,
    ...(attachments?.length ? { attachments, attachmentFiles } : {}),
    ...(runId ? { runId } : {}),
    ...(stepTitle ? { stepTitle } : {}),
    ...(choices?.length ? { choices } : {}),
    ...(memoryNotes?.length ? { memoryNotes } : {}),
    ...(recap !== undefined ? { recap } : {}),
    ...(fileLabel ? { fileLabel } : {}),
    ...(startedAt !== undefined ? { startedAt } : {}),
    ...drawn,
    usage,
  });
  sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
  return { success: true, filePath, answer: displayText ?? answer, title: conversationTitle, ...(memoryNotes?.length ? { memoryNotes } : {}), ...sent };
}

export function executeAgentRun(deps: AgentRunDeps, request: AgentRunRequest): Promise<AgentRunOutcome> {
  const { state, resumeFrom, strings } = request;
  const origin = request.origin ?? 'app';
  const deliveredPrompt = request.deliveredPrompt ?? state.goal;
  const flowManager = deps.flowManager;
  if (!flowManager) return Promise.resolve({ success: false, error: t(strings, 'agent.error.unavailable') });

  const { runId, goal } = state;
  let providerUrl = state.providerUrl;
  // The web switch stands for reading any public page, whichever tool does it, so a connector that
  // does leaves with `browser`. A bot's `web: false` is a missing grant instead, and the connector's
  // own grant answers for it there.
  const pageReadersOff = state.web === false && origin !== 'bot';
  const connectors = readRunConnectors(state).filter((id) => !pageReadersOff || !readsAnyPage(id));
  const command = state.mcpCommandName?.trim() || BUILTIN_AGENT_COMMAND;
  const emit = (event: AgentTraceEvent): void => {
    if (event.kind === 'plan') {
      state.plan = { steps: [...event.steps], done: [...event.done] };
      state.updatedAt = new Date().toISOString();
      void saveRunState(state);
    }
    sendToRenderer(IPC.AGENT_TRACE, { runId, event } satisfies AgentTracePayload);
    request.watch?.trace(event);
  };

  const controller = registerRun(runId);
  // Reset when the run leaves the queue, so the turn's duration is the run, not the wait.
  let startedAt = Date.now();
  const deliver = (args: DeliverArgs): Promise<AgentRunOutcome> => {
    const stepTitle = state.turns.map((turn) => turn.doing).filter(Boolean).at(-1);
    return deliverResult({
      ...args,
      startedAt,
      ...(stepTitle ? { stepTitle } : {}),
      ...(request.fileLabel ? { fileLabel: request.fileLabel } : {}),
    });
  };

  // The app's chat keeps a recap, written by the model with the answer; with no line the previous one stays.
  // A bot run in the same conversation leaves a stop instead: it was never asked for one.
  const recapFor = (line: string | null | undefined): string | undefined => (
    origin === 'app' ? (line || undefined) : ''
  );

  const attempt = async (taskId?: string): Promise<AgentRunOutcome> => {
    startedAt = Date.now();
    let releaseFound = (): void => {};
    try {
      // A conversation moved since the run was saved (an answer days later) is found by its id.
      const before = state.conversationPath;
      await adoptRunConversation(state);
      if (state.conversationPath && state.conversationPath !== before) {
        releaseFound = markConversationBusy(state.conversationPath, 'agent');
      }
      const report = (progress: AgentProgress): void => {
        const text = progressText(progress, strings);
        if (taskId) flowManager.setQueueTaskProgress(taskId, text);
        request.onProgressText?.(text);
        request.watch?.progress(progress, text);
      };
      const onProgress = taskId || request.onProgressText || request.watch ? report : undefined;
      const onTurn = (turn: AgentTurnRecord): void => {
        state.turns.push(turn);
        state.updatedAt = new Date().toISOString();
        void saveRunState(state);
      };
      // A bot's upload and a paste are scratch files outside every folder the agent reads: kept in
      // the chat media folder from the start (as the turn record would keep them), the run's tools
      // can name them and a resumed run still has them. A copy that fails leaves the scratch file.
      if (!resumeFrom?.length && state.attachments?.length && !isEphemeralDelivery(origin)) {
        const kept = await keptAttachmentPaths(state.attachments, false);
        state.attachments = state.attachments.map((file, index) => kept[index] || file);
      }
      const turnAttachments = resumeFrom?.length ? undefined : state.attachments;
      const lyricsReplies = new Set(state.pendingLyrics ?? []);
      const lyricsOnly = connectors.length === 1 && connectors[0] === BUILTIN_LYRICS_SERVER_ID;
      const allowsConnector = (id: string): boolean => !state.knowledgeOnly && state.connectors !== 'none'
        && (!request.allowedMcpServerIds || request.allowedMcpServerIds.includes(id)) && !request.deniedMcpServerIds?.includes(id);
      const lyricsAccess = config.lyricsConnectorEnabled && allowsConnector(BUILTIN_LYRICS_SERVER_ID);
      const canFindLyrics = connectors.includes(BUILTIN_LYRICS_SERVER_ID) && lyricsAccess;
      const translation = !resumeFrom?.length && !turnAttachments?.length ? lyricsTranslationIntent(goal, config.locale) : null;
      if (translation) {
        const { lyricsTranslationReply, previousLyrics } = await import('../lyrics/lyricsTranslation');
        const doc = translation.lookup ? null : isEphemeralDelivery(origin) ? await getTempChatConversation()
          : state.conversationPath ? (await loadConversation(state.conversationPath))?.doc : null;
        const translated = await lyricsTranslationReply(translation, previousLyrics(doc, state.replyTo, translation), lyricsAccess,
          config.translateConnectorEnabled !== false && allowsConnector(BUILTIN_TRANSLATE_SERVER_ID), controller.signal);
        if (translated) {
          const title = translated.answer;
          emit({ kind: 'done', title });
          return deliver({ prompt: translation.message, title, ...translated, resolvedTarget: providerUrl,
            providerName: t(strings, 'lyrics.translator'), command, origin, strings,
            conversationPath: state.conversationPath, recap: recapFor(null) });
        }
      }
      const lyricInput = canFindLyrics && !request.modelNamed && !resumeFrom?.length && !turnAttachments?.length && !state.replyTo
        ? (lyricsOnly ? lyricsCommandInput(goal) : naturalLyricsInput(goal)) : null;
      if (lyricInput) {
        const { findLyrics } = await import('../lyrics/lyricsConnection');
        const { lyricsReply, lyricsLookupMessage } = await import('../lyrics/lyricsOutput');
        const result = await findLyrics(lyricInput, controller.signal);
        // Free-form names that missed can still be corrected or separated by the agent.
        if (result.document || result.instrumental || result.found?.matches.length || !naturalLyricsInput(goal) || lyricInput.youtubeUrl) {
          const title = result.document?.title || result.query.title || t(strings, 'settings.mcp.lyrics.title');
          const answer = result.document ? title : lyricsLookupMessage(result);
          emit({ kind: 'done', title });
          const delivered = await deliver({ prompt: deliveredPrompt, title, answer, resolvedTarget: providerUrl,
            command, origin, strings, conversationPath: state.conversationPath, recap: recapFor(null),
            ...(result.document ? { displayText: lyricsReply(result.document) } : {}) });
          return { ...delivered, usedWeb: true };
        }
      }

      // The "AI responses" settings, for the URL shortcut's single send and for the agent's answer.
      const answerPrefs = agentPromptPrefs(await agentRunIsOwner(origin, request.memory));

      // A bot's own way with a page, in place of the shortcut below: a link alone that reads
      // complete goes out as it is, and anything else reaches the agent with what was read.
      const botLinks = origin === 'bot' && !resumeFrom?.length && !state.attachments?.length;
      const allows: LinkSiteFilter = (site) => currentLinkSiteFilter()(site);
      const analyzeLink = botLinks ? botPageAnalyzeLinkOf(goal, allows) : null;
      if (analyzeLink && !request.modelNamed) {
        providerUrl = resolveAnalysisTarget('article', providerUrl);
        state.providerUrl = providerUrl;
      }
      const botPage = botLinks && !analyzeLink
        ? await readBotRunPage(state, { named: connectors, allows, ...(request.modelNamed ? { modelNamed: true } : {}) }, controller.signal)
        : null;
      if (botPage?.kind === 'forward') {
        const { page } = botPage;
        emit({ kind: 'done', title: page.title });
        const pageForward = pageForwardOf(page, strings);
        const delivered = await deliver({
          prompt: deliveredPrompt,
          title: page.title,
          answer: pageForwardMessage(pageForward),
          resolvedTarget: providerUrl,
          strings,
          origin,
          command,
          conversationPath: state.conversationPath,
          recap: recapFor(null),
        });
        return { ...delivered, usedWeb: true, pageForward };
      }
      if (botPage?.kind === 'agent') {
        state.linkedPage = botPage.linked;
        void saveRunState(state);
      }

      // Naming a connector is the user saying which server should answer, so the "goal is just
      // a URL" shortcut — which fetches a web page instead — would quietly answer a different
      // question. `web === false` rules it out for the same reason it removes `browser`:
      // fetching the page IS going online, whoever typed the URL.
      // A message replied to is part of the question, so a link typed under it is not the whole of it.
      // The analyze button is that same single send, for anyone who may talk to the bot.
      if ((state.web !== false || analyzeLink) && connectors.length === 0 && !resumeFrom?.length && !state.attachments?.length && !state.replyTo && !state.linkedPage) {
        report({ stage: 'thinking' });
        const { result: shortcut, usage: shortcutUsage } = await measureTokens(
          () => runUrlShortcut(analyzeLink ?? goal, providerUrl, flowManager.getExecutorDeps(), strings, controller.signal, {
            mapQuestions: request.linkQuestions === true,
            ...(request.modelNamed ? { preserveTarget: true } : {}),
            ...(origin !== 'bot' ? { hotelReviews: true } : {}),
            ...(answerPrefs ? { instruction: buildCombinedPromptFromPrefs(answerPrefs, strings) } : {}),
          }),
        );
        if (shortcut) {
          state.providerUrl = shortcut.providerUrl;
          const shortcutAnswer = shortcut.answer.trim();
          if (!shortcutAnswer) {
            const error = t(strings, 'agent.error.incomplete');
            emit({ kind: 'failed', error });
            return { success: false, error };
          }
          const shortcutTitle = shortcut.title?.trim() ?? '';
          emit({ kind: 'done', title: shortcutTitle });
          // Fetching the pasted page IS going online, so the composer is told as for a web tool.
          const delivered = await deliver({
            prompt: deliveredPrompt,
            title: shortcutTitle,
            answer: shortcutAnswer,
            resolvedTarget: shortcut.providerUrl,
            strings,
            origin,
            command,
            conversationPath: state.conversationPath,
            usage: shortcutUsage,
            // The shortcut writes no recap line; `recapFor` decides what the turn keeps.
            recap: recapFor(null),
            ...(shortcut.leadPhotos?.length ? { leadPhotos: shortcut.leadPhotos } : {}),
          });
          return { ...delivered, usedWeb: true };
        }
      }

      // Past the link shortcut, which keeps its one plain line. Nobody watches a bot run's trace.
      if (origin !== 'bot') emit({ kind: 'started', at: startedAt });
      await saveRunState(state);

      const resuming = Boolean(resumeFrom?.length);
      const prior = await loadPriorRuns(state).catch((): PriorRuns => ({ runs: [], userWords: '' }));
      const priorEvidence = priorEvidenceOf(prior, state, resuming);
      // Earlier runs first, then what this run itself saved before it paused for a question.
      const conversationFlows = conversationFlowRefs([...prior.runs, ...(resuming ? [state] : [])], () => flowManager.getAll());
      const recordFlow = (saved: FlowDefinition): FlowDefinition => {
        state.flows = [...(state.flows ?? []).filter((ref) => ref.id !== saved.id), { id: saved.id, name: saved.name }];
        void saveRunState(state);
        return saved;
      };
      const previousActions = resuming ? state.evidence?.actions ?? [] : [];
      const persistEvidence = (evidence: EvidenceSnapshot, actions: readonly ActionRecord[]): void => {
        state.evidence = { facts: evidence.facts, actions: [...previousActions, ...actions] };
      };
      const flowsInChat = origin === 'bot' ? request.flowsInChat : undefined;
      // Read once for the run: whom "me" and a name in a flow the admin builds resolve to.
      const flowRecipients = flowsInChat ? await botRunRecipients(flowsInChat) : undefined;
      const memory = await resolveAgentMemory(origin, request.memory);
      const userMemory = agentMemoryBlock(memory);
      const prefsBlock = answerPrefs ? renderAgentPrefsBlock(answerPrefs) : '';
      // An unreadable conversation costs the recap its history, never the run.
      const recapRule = origin === 'app'
        ? agentRecapBlock(await conversationRecap(state, origin).catch(() => undefined))
        : '';

      // The Office connector edits in the workspace only: the attachments get working copies there, once.
      if (state.workingCopies === undefined && config.officeConnectorEnabled && state.attachments?.some(isOfficeAttachment)) {
        state.workingCopies = await officeWorkingCopies(state.attachments);
        void saveRunState(state);
      }
      const baseScope = request.toolScope ?? (origin === 'bot' ? BOT_TOOL_SCOPE : FULL_TOOL_SCOPE);
      const attachedFiles = await attachedFileNames(state.attachments, state.workingCopies);
      const uploads = modelUploads(providerUrl, state.attachments);
      const knowledge = knowledgeEntriesFor(
        request.toolScope ? (request.toolScope.knowledge ?? []).map((entry) => entry.id) : origin === 'bot' ? [] : 'all',
        state.knowledgeIds ?? [],
        state.goal,
      );
      // "Knowledge base only": the attached bases and nothing else — no files on this computer, no web,
      // no connectors, no flows. The user's choice on the composer, not a reading of their words.
      const onlyBases = knowledgeOnlyBases(state, knowledge);

      const { result: outcome, usage } = await measureTokens(() => runAgent(
        goal,
        providerUrl,
        flowManager.getExecutorDeps(),
        {
          onProgress,
          onTrace: emit,
          onTurn,
          resumeFrom,
          resumePlan: state.plan,
          runId,
          ...(origin === 'bot' ? { unattended: true } : {}),
          ...(prefsBlock ? { answerPrefs: prefsBlock } : {}),
          ...(prefsReshapeAnswers(answerPrefs) ? { prefsReshapeAnswers: true } : {}),
          // The same switch the chat honours: the UI language unless the user asks for another.
          ...(config.syncSystemLanguageToModel ? { answerLanguage: languageForLocale(config.locale) } : {}),
          ...(answerScript(goal, config.locale, config.syncSystemLanguageToModel) !== 'latin' ? { rejectLatinDoing: true } : {}),
          ...(userMemory ? { userMemory } : {}),
          ...(recapRule ? { recapRule } : {}),
          ...(priorEvidence ? { priorEvidence } : {}),
          ...(state.intent ? { intent: state.intent as GoalIntent } : {}),
          onIntent: (declared) => {
            state.intent = { change: [...declared.change], content: declared.content };
            void saveRunState(state);
          },
          ...(state.maxTurns ? { maxTurns: state.maxTurns } : {}),
          ...(state.conversationPath ? { conversationPath: state.conversationPath } : {}),
          // Only the desktop composer's run is the temporary chat; a bot run never reads it.
          ...(isEphemeralDelivery(origin) ? { temporaryChat: true } : {}),
          ...(uploads?.length ? { attachments: uploads } : {}),
          ...(attachedFiles.length ? { attachedFiles } : {}),
          ...(state.replyTo ? { replyTo: state.replyTo } : {}),
          ...(state.recentChat?.length ? { recentChat: state.recentChat } : {}),
          ...(state.chatRecap ? { chatRecap: true as const } : {}),
          ...(state.linkedPage ? { linkedPage: state.linkedPage } : {}),
          ...(state.withheldConnectors?.length ? { withheldConnectors: state.withheldConnectors } : {}),
          signal: controller.signal,
          // Sizes a BYOK run from the window its provider reports (5 s lookup, cached); a browser
          // target never asks, and a failed lookup keeps today's sizes.
          getContextTokens: getByokContextTokensForUrl,
          onConfirm: buildAgentConfirm(deps.getMainWin, strings, origin, runId),
          // The always-allow list is the user's own: the desktop, and the owner's bot chat, which may
          // add to it. Anyone else's bot run asks in its chat every time.
          ...(origin === 'app' || (origin === 'bot' && request.shellInChat && request.shellTrustInChat)
            ? { trustedShell: trustedShellCommands }
            : {}),
          ...(origin === 'bot' && request.shellInChat
            ? {
              shellApproval: (req: ShellConfirmRequest) => shellApprovalText(req, strings),
              ...(request.shellTrustInChat ? { onShellAlwaysAllow: addTrustedShellCommands } : {}),
            }
            : {}),
          ...(origin === 'bot' && request.connectorChangesInChat
            ? {
              connectorApproval: (req: McpConfirmRequest) => connectorApprovalText(req, strings),
              ...(request.connectorChangesInChat === true ? {} : { connectorApprovalServers: request.connectorChangesInChat }),
            }
            : {}),
          ...(flowsInChat
            ? {
              flowApproval: { hold: { owner: flowsInChat.owner, asker: flowsInChat.requester }, text: (req: FlowSaveRequest) => flowApprovalText(req, strings) },
              ...(flowRecipients ? { recipients: flowRecipients } : {}),
              onEnableFlow: (flowId: string) => flowManager.enableFlowFromAgent(flowId),
            }
            : {}),
          // Every bot run gets these, admin or not now: an answer to a held flow clears it either way.
          ...(origin === 'bot'
            ? {
              ...(state.pendingFlow ? { pendingFlow: state.pendingFlow } : {}),
              onPendingFlow: (pending: AgentPendingFlow | undefined) => {
                if (pending) state.pendingFlow = pending;
                else delete state.pendingFlow;
                void saveRunState(state);
              },
            }
            : {}),
          onStepBudget: (ceiling) => {
            state.maxTurns = ceiling;
            void saveRunState(state);
          },
          // Two narrowings, both applied here. A bot run can never answer a confirmation dialog —
          // both bot entry points pass `getMainWin: () => null` — so the tools that need one are
          // removed from its vocabulary rather than offered and then refused, which would burn a
          // turn and a queue slot per attempt. On top of that, `state.web === false` is the
          // composer's "web" checkbox, which takes the three online tools out of every scope.
          // `draw_image` goes wherever a picture can reach the user — the desktop chat; a bot's
          // scope says whether this account may draw — never on the wording: the model reads what
          // was meant.
          // `agoda_reviews` is the desktop's alone for now, and goes with the web checkbox.
          // `export_file` wherever a file reaches the user: the desktop chat (it is also how a file
          // becomes a PDF there), and a bot whose platform can send one.
          // The knowledge bases: every one on the desktop, a bot account's granted ones (its
          // `toolScope.knowledge`, set by the bot caller); local reads, so the web switch leaves them.
          toolScope: onlyBases ? knowledgeOnlyScope(onlyBases.entries) : withKnowledgeCapability(withDocumentCapability(
            withPictureCapability(
              withWebCapability(
                withHotelReviewCapability(
                  baseScope,
                  request.toolScope ? request.toolScope.hotelReviews === true : origin !== 'bot',
                ),
                state.web !== false,
              ),
              request.toolScope ? request.toolScope.pictures === true : origin !== 'bot',
            ),
            request.toolScope ? request.toolScope.documents === true : origin !== 'bot',
          ), knowledge),
          ...(onlyBases ? { knowledgeOnly: knowledgeOnlyRules(onlyBases.bases, undefined, state.knowledgeFiles) } : {}),
          // A bot's answer is read on a phone: a skill with a compact form for that uses it.
          ...(origin === 'bot' ? { phoneChat: true } : {}),
          drawImage: agentPictureDrawer(state),
          keepPictures: agentPictureKeeper(state),
          // A bot run's files follow the downloads' keep time; nobody at the computer asked to keep them.
          keepDisplayText: (text) => { lyricsReplies.add(text); },
          keepDocuments: agentDocumentKeeper(state, { transient: origin === 'bot' }),
          // Without the local grant, what a connector may still read: what was sent and what was made.
          ownFiles: () => [...(state.attachments ?? []), ...(state.documents ?? [])],
          // A PDF of a local file is a read of it: only a run that may `file_read` names one.
          exportFile: agentFileExporter(state, { readsFiles: baseScope.skills.includes('file_read') }, { transient: origin === 'bot' }),
          onSaveFlow: async (flow) => recordFlow(await flowManager.saveGeneratedFlow(flow)),
          // The desktop dialog's approval of a one-time flow switches it on (`build_flow`).
          ...(origin === 'app' ? { onEnableFlow: (flowId: string) => flowManager.enableFlowFromAgent(flowId) } : {}),
          onReplaceFlow: async (flow) => recordFlow(await flowManager.replaceFlowFromAgent(flow)),
          listFlows: () => flowManager.getAll(),
          // A bot's test run is marked as one (connector steps change nothing, bot-command flows run).
          onRunFlow: (flowId) => flowManager.queueExecution(flowId, undefined, origin === 'bot' ? 'bot' : 'ui'),
          ...(conversationFlows.length > 0 ? { conversationFlows } : {}),
          // Keyed by the run id so the chat turn and the Flow Builder panel read the same stream.
          onFlowBuild: (event) => sendBuildEvent(runId, event, strings),
          // Disclosure, not restriction: the built-in tools stay in scope so the model can
          // decide the connector is not the right instrument for this turn. Never `[]` — an
          // empty array filters every server out and, with built-ins still present, produces a
          // silent zero-connector run instead of an error.
          ...(connectors.length > 0 && !onlyBases ? { mcpServerIds: connectors } : {}),
          // The restriction the run was started with, read off the saved state so a resume keeps it.
          ...(state.connectors === 'none' || onlyBases ? { noConnectors: true } : {}),
          ...(request.allowedMcpServerIds ? { allowedMcpServerIds: request.allowedMcpServerIds } : {}),
          ...(pageReadersOff || request.deniedMcpServerIds
            ? { deniedMcpServerIds: [...(pageReadersOff ? ANY_PAGE_CONNECTOR_IDS : []), ...(request.deniedMcpServerIds ?? [])] }
            : {}),
        },
      ));

      const actions = outcome.actions ?? [];
      persistEvidence(outcome.evidence ?? { facts: [], actions: [] }, actions);
      const usedWeb = state.turns.some((turn) => isWebTool(turn.tool));

      if (outcome.kind === 'question') {
        if (lyricsReplies.size) state.pendingLyrics = [...lyricsReplies];
        const choices = outcome.choices ?? [];
        const questionText = numberedQuestion(outcome.question, choices);
        const delivered = await deliver({
          prompt: deliveredPrompt,
          title: '',
          answer: questionText,
          resolvedTarget: providerUrl,
          strings,
          origin,
          command,
          conversationPath: state.conversationPath,
          usage,
          attachments: turnAttachments,
          ...(isEphemeralDelivery(origin) ? {} : { runId }),
          ...(choices.length > 0 ? { choices } : {}),
          // A question is not an answer: the recap the conversation had still holds.
          recap: recapFor(null),
        });
        state.status = 'awaiting';
        state.updatedAt = new Date().toISOString();
        if (delivered.filePath) {
          state.conversationPath = delivered.filePath;
          await adoptRunConversation(state);
        }
        await saveRunState(state);
        emit({ kind: 'question', question: outcome.question, ...(choices.length > 0 ? { choices } : {}) });
        return {
          ...delivered,
          question: outcome.question,
          ...(choices.length > 0 ? { choices } : {}),
          ...(outcome.shellApproval ? { shellApproval: true } : {}),
          ...(usedWeb ? { usedWeb } : {}),
          runId,
          ...(state.mcpServerIds?.length ? { mcpServerIds: [...state.mcpServerIds] } : {}),
        };
      }

      // Out before the memory reads the answer, as in chat; taken from any run, so a bot never shows one.
      const { recap: recapLine, body: recapStripped } = extractRecapLine(outcome.answer.trim());
      const { text: answer, notes: memoryNotes } = await settleAgentMemory(
        recapStripped,
        memory,
        state,
        origin,
        (key) => t(strings, key),
      );
      if (!answer) {
        state.status = 'failed';
        state.error = t(strings, 'agent.error.incomplete');
        state.updatedAt = new Date().toISOString();
        await saveRunState(state);
        emit({ kind: 'failed', error: state.error });
        return { success: false, error: state.error };
      }

      // When every write failed and there is no per-change footer, a failure notice is appended so the
      // answer never ends on a success it did not achieve; otherwise the footer is appended.
      const footer = buildActionFooter(actions, (key, vars) => t(strings, key, vars));
      // Same guarantee for the goal as a whole: an answer the run knows is partial says so in a line
      // the model did not write, ahead of the footer about what each change really did.
      // The sources go on only now: the recap and memory lines are read off the reply's tail, and a
      // list after them hid both.
      const sourced = withSourcesSection(answer, outcome.sources, t(strings, 'search.output.sources'));
      const answered = withCompletionNotice(sourced, completionNotice(outcome.completion, (key, vars) => t(strings, key, vars)));
      const finalAnswer = writesAllFailed(outcome.writes) && !footer
        ? withWriteFailureNotice(
          answered,
          outcome.writes,
          t(strings, 'agent.writes.allFailed', { count: String(outcome.writes.attempted) }),
        )
        : withActionFooter(answered, footer);

      const ephemeral = isEphemeralDelivery(origin);
      state.status = 'done';
      delete state.pendingLyrics;
      state.result = { title: outcome.title, content: finalAnswer, completion: outcome.completion };
      state.updatedAt = new Date().toISOString();
      emit({ kind: 'done', title: outcome.title });
      // A finished run is kept so its trace can be reopened; `pruneOldRuns` reclaims it once stale
      // and `shouldOfferOnRestart` never offers a done run. Ephemeral runs leave no file.
      if (ephemeral) await deleteRunState(runId);
      else await saveRunState(state);
      const delivered = await deliver({
        prompt: deliveredPrompt,
        title: outcome.title,
        answer: finalAnswer,
        resolvedTarget: providerUrl,
        strings,
        origin,
        command,
        conversationPath: state.conversationPath,
        usage,
        attachments: turnAttachments,
        // No run id when ephemeral (the file was just removed) or when no tool ran (an empty trace is noise).
        ...(ephemeral || state.turns.length === 0 ? {} : { runId }),
        ...(memoryNotes.length > 0 ? { memoryNotes } : {}),
        recap: recapFor(recapLine),
        pictures: runPictures(state),
        documents: runDocuments(state),
        ...(lyricsReplies.size ? { displayText: [...(lyricsOnly ? [] : [finalAnswer]), ...lyricsReplies].join('\n\n') } : {}),
      });
      return usedWeb ? { ...delivered, usedWeb } : delivered;
    } catch (err: unknown) {
      const aborted = controller.signal.aborted;
      const message = aborted
        ? t(strings, 'agent.error.cancelled')
        : agentFailureText(err, strings, command, providerUrl);
      const raw = err instanceof Error ? err.message : String(err);
      const detail = !aborted && raw !== message ? raw : undefined;
      state.status = aborted ? 'cancelled' : 'failed';
      state.error = message;
      // The run file keeps the English the user's sentence replaced, so a copied trace still says why.
      state.errorDetail = detail;
      state.updatedAt = new Date().toISOString();
      await saveRunState(state);
      emit(aborted ? { kind: 'cancelled' } : { kind: 'failed', error: message });
      sendLog(`❌ [Agent] ${message}${detail ? ` — ${detail}` : ''}`);
      return { success: false, error: message };
    } finally {
      releaseFound();
      unregisterRun(runId);
    }
  };

  // One agent run on the stats page, whichever path answered it (the link shortcut included), and
  // every model request inside it — delegated helpers too — attributed to it. A resume is the same
  // run continuing, so only the call that finishes it records an outcome — and a failed run the user
  // resumes was already counted when it failed, so its resume adds nothing.
  //
  // A bot run reads the public web only, the link shortcut included; `isBotRun` as well as the
  // origin, so a bot run's state can never be resumed into the open web by another entry point.
  const run = (taskId?: string): Promise<AgentRunOutcome> => publicWebOnlyIf(origin === 'bot' || isBotRun(state), () => runInMetricDomain('agent', async () => {
    const alreadyCounted = state.metricCounted === true;
    const result = await attempt(taskId);
    const outcome = alreadyCounted ? null : agentRunMetricOutcome(result, state);
    if (outcome) noteRunOutcome('agent', outcome);
    // Only a failure is marked: a finished run cannot be resumed, and an ephemeral one's file is gone.
    if (outcome && outcome !== 'success') {
      state.metricCounted = true;
      await saveRunState(state);
    }
    return result;
  }));

  // Busy from queued to delivered: the answer (or the question) is written into this conversation.
  return busyUntilSettled(state.conversationPath, 'agent', flowManager.enqueueExternalTask(
    `/${command} ${summarizeGoal(goal)}`,
    run,
    (err) => {
      unregisterRun(runId);
      return { success: false, error: agentFailureText(err, strings, command, providerUrl) };
    },
    runId,
    undefined,
    state.conversationPath,
  ));
}

/** Where the run's conversation is now, and its id, so a later answer finds it after a move. */
async function adoptRunConversation(state: AgentRunState): Promise<void> {
  if (!state.conversationPath) return;
  const found = await resolveConversationPath({ path: state.conversationPath, id: state.conversationId });
  if (!found) return;
  state.conversationPath = found;
  const id = await conversationIdAt(found);
  if (id) state.conversationId = id;
}
