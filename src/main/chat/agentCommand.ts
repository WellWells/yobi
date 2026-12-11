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
  AnswerVideoList,
  BotPageForward,
  FlowDefinition,
  PlaceCard,
} from '../../shared/types';
import { placeLineOf, type TurnPlace } from '../../shared/placeLine';
import { conversationFlowRefs } from '../flow/flowEdit';
import { pickConversationTitle } from '../../shared/conversationTitle';
import { attachmentMetaNames, type TurnButton } from '../../shared/conversationDoc';
import { compactPreview } from '../../shared/textBudget';
import { listOutputFiles } from '../files';
import { deliverCommandResultToTempChat, saveCommandOutput } from './commandOutput';
import { keptAttachmentPaths } from './turnAttachments';
import { lyricsTranslationIntent } from '../../shared/lyricsTranslation';
import { lyricsCommandInput, naturalLyricsInput } from '../../shared/lyricsInput';
import { dropRepeatedLines } from './repeatedLines';
import { lyricsVerdict, shownLyricsSong, withdraws, type LyricsSong } from './lyricsShown';
import { runUrlShortcut } from './urlShortcut';
import { resolveAnalysisTarget } from '../linkAnalysis';
import { currentLinkSiteFilter, mapsLinksRecognized } from '../linkRecognition';
import { placeReplyTo, placeTurnMedia, placeTurnOf } from '../maps/placeReply';
import { linkRequestText } from '../botChat/wakeWord';
import { botPageAnalyzeLinkOf, pageForwardOf, readBotRunPage } from '../pageRead/botPageLink';
import { pageForwardMessage } from '../botChat/pageForward';
import { getTempChatConversation, isTempChatMode } from '../tempChat';
import { sendLog, sendToRenderer } from '../helpers';
import { runLogTag, withLogTag } from '../logScope';
import { agentFailureRecord } from './agentFailureRecord';
import { buildCombinedPromptFromPrefs, localizeUserFacingError, t } from '../i18n';
import { agentPromptPrefs, agentRunIsOwner, prefsReshapeAnswers, renderAgentPrefsBlock } from './agentPrefs';
import { getProviderLabel } from '../providers';
import { getByokContextTokensForUrl } from '../providers/byokModelLimits';
import { runAgent } from '../flow/agent/agentEngine';
import { closeNotes, notesWaiting, openNotes, takeNotes } from '../flow/agent/runNotes';
import { sendBuildEvent } from '../flow/flowBuildBroadcast';
import { withWriteFailureNotice, writesAllFailed } from '../flow/agent/writeOutcome';
import { buildActionFooter, withActionFooter } from '../flow/agent/actionOutcome';
import { completionNotice, unreadPageAsked, withCompletionNotice } from '../flow/agent/completion';
import { extractRecapLine } from './recapLine';
import { withSourcesSection } from '../flow/agent/agentCitations';
import { knowledgeEntriesFor, knowledgeOnlyBases, knowledgeOnlyRules } from '../flow/agent/agentKnowledge';
import { agentRecapParts } from './recapPrompt';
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
import { agentVideoList, videoListAnswer, videoListTurnButtons } from './agentVideoList';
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
import { usageSpentBy } from '../tokenSpent';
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
import { agentImageFinder, agentPictureDrawer, agentPictureKeeper, runPictures } from './agentPictures';

type Strings = Record<string, string>;

const SCOPE_ERROR_KEYS: Record<AgentScopeFailure, string> = {
  'not-connected': 'mcp.command.notConnected',
  'no-room': 'mcp.command.noRoom',
};

const RUN_ERROR_KEYS: Record<AgentRunFailure, string> = {
  invalid_output: 'agent.error.incomplete',
  step_limit: 'agent.error.stepLimit',
  stale_provider: 'agent.error.staleProvider',
};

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
  modelNamed?: boolean;
  onProgressText?: (text: string) => void;
  watch?: AgentRunWatch;
  readAnywhere?: boolean;
  toolScope?: AgentToolScope;
  memory?: AgentMemoryContext;
  linkQuestions?: boolean;
  allowedMcpServerIds?: readonly string[];
  deniedMcpServerIds?: readonly string[];
  shellInChat?: boolean;
  shellTrustInChat?: boolean;
  connectorChangesInChat?: true | readonly string[];
  flowsInChat?: { owner: boolean; requester: { platform: BotPlatform; userId: string } };
  fileLabel?: string;
  videoListButtons?: boolean;
}

export interface AgentRunOutcome extends AgentCommandResult {
  inlineLyrics?: true;
  answer?: string;
  title?: string;
  memoryNotes?: MemoryNote[];
  shellApproval?: boolean;
  files?: string[];
  documents?: string[];
  pageForward?: BotPageForward;
  leadPhotos?: string[];
  placeCard?: PlaceCard;
  pictureUrls?: string[];
  videoList?: AnswerVideoList;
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
  image_search: 'agent.progress.imageSearch',
  agoda_reviews: 'agent.progress.agodaReviews',
  export_file: 'agent.progress.exportFile',
  use_skill: 'agent.progress.useSkill',
  movie_info: 'agent.progress.movieInfo',
  price_search: 'agent.progress.priceSearch',
  ai_usage: 'agent.progress.aiUsage',
  kb_search: 'agent.progress.kbSearch',
  statute: 'agent.progress.statute',
  court_search: 'agent.progress.courtSearch',
  court_read: 'agent.progress.courtRead',
  legal_source: 'agent.progress.legalSource',
};

export function progressText(progress: AgentProgress, strings: Strings): string {
  if (progress.stage === 'connecting') return t(strings, 'agent.progress.connecting', { server: progress.server });
  if (progress.stage !== 'tool') return t(strings, 'agent.progress.thinking');
  if (progress.server) return t(strings, 'agent.progress.tool', { tool: progress.server });
  if (isBuiltinTool(progress.tool)) return t(strings, BUILTIN_PROGRESS_KEYS[progress.tool]);
  if (!isAllowedTool(progress.tool)) return t(strings, 'agent.progress.connector');
  const research = progress.tool === 'research' ? researchLabel(progress.depth, (key) => t(strings, key)) : null;
  return t(strings, 'agent.progress.tool', { tool: research ?? t(strings, `flow.skill.${progress.tool}`) });
}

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
  answers?: string;
  holdsPrivate?: boolean;
}

async function loadPriorRuns(state: AgentRunState, origin: CommandOrigin): Promise<PriorRuns> {
  if (isEphemeralDelivery(origin)) {
    const turns = (await getTempChatConversation())?.turns ?? [];
    return { runs: [], userWords: '', answers: turns.map((turn) => turn.response).join('\n'), holdsPrivate: turns.length > 0 };
  }
  if (!state.conversationPath) return { runs: [], userWords: '' };
  const doc = (await loadConversation(state.conversationPath))?.doc;
  const runIds = [...new Set((doc?.turns ?? [])
    .map((turn) => turn.meta.r)
    .filter((id): id is string => Boolean(id) && id !== state.runId))].slice(-PRIOR_RUNS_LIMIT);
  const runs = await Promise.all(runIds.map((id) => loadRunState(id).catch(() => null)));
  return {
    runs: runs.filter((run): run is AgentRunState => run !== null),
    userWords: (doc?.turns ?? []).map((turn) => turn.prompt).join('\n'),
    answers: (doc?.turns ?? []).map((turn) => turn.response).join('\n'),
    ...((doc?.turns ?? []).some((turn) => turn.meta.a?.length) ? { holdsPrivate: true } : {}),
  };
}

async function conversationRecap(state: AgentRunState, origin: CommandOrigin): Promise<string | undefined> {
  const doc = isEphemeralDelivery(origin)
    ? await getTempChatConversation()
    : state.conversationPath ? (await loadConversation(state.conversationPath))?.doc : null;
  return doc ? currentRecap(doc)?.text : undefined;
}

type PriorStep = Pick<AgentTurnRecord, 'tool' | 'config' | 'observation'>;

const PRIVATE_STEP: PriorStep = { tool: 'file_read', config: {}, observation: '' };

function stepsOfRun(run: AgentRunState): PriorStep[] {
  const own = run.turns.flatMap((turn) => [...(turn.subagentSteps ?? []).map(({ tool }) => ({ tool, config: {}, observation: '' })), turn]);
  return run.attachments?.length ? [PRIVATE_STEP, ...own] : own;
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
  command: string;
  conversationPath?: string;
  usage?: TokenUsage;
  attachments?: string[];
  runId?: string;
  stepTitle?: string;
  choices?: string[];
  memoryNotes?: MemoryNote[];
  recap?: string;
  fileLabel?: string;
  startedAt?: number;
  pictures?: string[];
  documents?: string[];
  leadPhotos?: string[];
  place?: TurnPlace;
  buttons?: TurnButton[];
}

function lyricsDisplay(answer: string, shown: ReadonlySet<string>): string {
  const own = answer ? dropRepeatedLines(answer, shown) : '';
  return [...(own ? [own] : []), ...shown].join('\n\n');
}

function isEphemeralDelivery(origin: CommandOrigin): boolean {
  return origin === 'app' && isTempChatMode();
}

async function deliverResult(args: DeliverArgs): Promise<AgentRunOutcome> {
  const {
    prompt, title, answer, resolvedTarget, strings, origin, command,
    conversationPath, usage, attachments, runId, stepTitle, choices, memoryNotes, recap, fileLabel, startedAt, pictures, documents,
    leadPhotos, displayText, place, buttons,
  } = args;
  const conversationTitle = pickConversationTitle({ resolved: title, prompt });
  const shown = [...(leadPhotos ?? []), ...(pictures ?? [])];
  const drawn = {
    ...(displayText ? { displayText } : {}),
    ...(shown.length > 0 ? { chatMedia: shown } : {}),
    ...(documents?.length ? { files: documents } : {}),
    ...(place ? { place } : {}),
    ...(buttons?.length ? { buttons } : {}),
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

  const recapFor = (line: string | null | undefined): string | undefined => (
    origin === 'app' ? (line || undefined) : ''
  );

  const attempt = async (taskId?: string): Promise<AgentRunOutcome> => {
    startedAt = Date.now();
    let releaseFound = (): void => {};
    try {
      const before = state.conversationPath;
      await adoptRunConversation(state);
      if (state.conversationPath && state.conversationPath !== before) {
        releaseFound = markConversationBusy(state.conversationPath, 'agent', runId);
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
        withdrawLyrics(turn);
        state.updatedAt = new Date().toISOString();
        void saveRunState(state);
      };
      if (!resumeFrom?.length && state.attachments?.length && !isEphemeralDelivery(origin)) {
        const kept = await keptAttachmentPaths(state.attachments, false);
        state.attachments = state.attachments.map((file, index) => kept[index] || file);
      }
      const turnAttachments = resumeFrom?.length ? undefined : state.attachments;
      const lyricsReplies = new Set(state.pendingLyrics ?? []);
      const lyricsSongs = new Map<string, LyricsSong>();
      const keepLyrics = (text: string, result?: string): void => {
        lyricsReplies.add(text);
        const song = result ? shownLyricsSong(result) : null;
        if (song) lyricsSongs.set(text, song);
      };
      function withdrawLyrics(turn: AgentTurnRecord): void {
        const verdict = lyricsVerdict(turn.tool, turn.config, turn.observation);
        if (!verdict) return;
        for (const [text, song] of lyricsSongs) {
          if (!withdraws(verdict, song)) continue;
          lyricsReplies.delete(text);
          lyricsSongs.delete(text);
          sendLog('🎵 [Agent] a later lookup ruled out the song shown earlier; its words are withdrawn');
        }
      }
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

      const answerPrefs = agentPromptPrefs(await agentRunIsOwner(origin, request.memory));

      const placeText = origin === 'bot' ? linkRequestText(goal).trim() : goal.trim();
      const placeLine = mapsLinksRecognized() && !resumeFrom?.length && !state.attachments?.length && !state.replyTo
        && !state.knowledgeOnly && (origin === 'bot' || state.web !== false)
        ? placeLineOf(placeText)
        : null;
      const placeReply = placeLine && !request.modelNamed ? await placeReplyTo(placeText, strings, controller.signal) : null;
      if (placeReply) {
        const { title, answer, source, place } = placeTurnOf(placeReply, strings);
        const media = await placeTurnMedia(placeReply);
        emit({ kind: 'done', title });
        const delivered = await deliver({
          prompt: deliveredPrompt,
          title,
          answer,
          resolvedTarget: providerUrl,
          providerName: source,
          strings,
          origin,
          command,
          conversationPath: state.conversationPath,
          recap: recapFor(null),
          ...(media.length > 0 ? { pictures: media } : {}),
          ...(place ? { place } : {}),
        });
        return {
          ...delivered,
          usedWeb: true,
          ...(placeReply.kind === 'card' ? { placeCard: placeReply.card } : { pictureUrls: placeReply.urls }),
        };
      }

      const botLinks = origin === 'bot' && !placeLine && !resumeFrom?.length && !state.attachments?.length;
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

      const readsLink = placeLine !== null || ((state.web !== false || analyzeLink) && connectors.length === 0);
      if (readsLink && !resumeFrom?.length && !state.attachments?.length && !state.replyTo && !state.linkedPage) {
        report({ stage: 'thinking' });
        const { result: shortcut, usage: shortcutUsage } = await measureTokens(
          () => runUrlShortcut(placeLine ? placeText : analyzeLink ?? goal, providerUrl, flowManager.getExecutorDeps(), strings, controller.signal, {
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
            recap: recapFor(null),
            ...(shortcut.leadPhotos?.length ? { leadPhotos: shortcut.leadPhotos } : {}),
          });
          return { ...delivered, usedWeb: true };
        }
      }

      if (origin !== 'bot') emit({ kind: 'started', at: startedAt });
      await saveRunState(state);

      const resuming = Boolean(resumeFrom?.length);
      const prior = await loadPriorRuns(state, origin).catch((): PriorRuns => ({ runs: [], userWords: '' }));
      const priorEvidence = priorEvidenceOf(prior, state, resuming);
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
      const flowRecipients = flowsInChat ? await botRunRecipients(flowsInChat) : undefined;
      const memory = await resolveAgentMemory(origin, request.memory);
      const userMemory = agentMemoryBlock(memory);
      const prefsBlock = answerPrefs ? renderAgentPrefsBlock(answerPrefs) : '';
      const recap = origin === 'app'
        ? agentRecapParts(await conversationRecap(state, origin).catch(() => undefined))
        : null;

      if (state.workingCopies === undefined && config.officeConnectorEnabled && state.attachments?.some(isOfficeAttachment)) {
        state.workingCopies = await officeWorkingCopies(state.attachments);
        void saveRunState(state);
      }
      const baseScope = request.toolScope ?? (origin === 'bot' ? BOT_TOOL_SCOPE : FULL_TOOL_SCOPE);
      const readAnywhere = request.readAnywhere === true;
      const attachedFiles = await attachedFileNames(state.attachments, state.workingCopies);
      const uploads = modelUploads(providerUrl, state.attachments);
      const knowledge = knowledgeEntriesFor(
        request.toolScope ? (request.toolScope.knowledge ?? []).map((entry) => entry.id) : origin === 'bot' ? [] : 'all',
        state.knowledgeIds ?? [],
        state.goal,
      );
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
          ...(config.syncSystemLanguageToModel ? { answerLanguage: languageForLocale(config.locale) } : {}),
          ...(answerScript(goal, config.locale, config.syncSystemLanguageToModel) !== 'latin' ? { rejectLatinDoing: true } : {}),
          ...(userMemory ? { userMemory } : {}),
          ...(recap ? { recapRule: recap.rule } : {}),
          ...(recap?.current ? { currentRecap: recap.current } : {}),
          ...(priorEvidence ? { priorEvidence } : {}),
          ...(prior.runs.length > 0 || prior.holdsPrivate ? { priorSteps: [...(prior.holdsPrivate ? [PRIVATE_STEP] : []), ...prior.runs.flatMap(stepsOfRun)] } : {}),
          ...(prior.answers ? { conversationAnswers: prior.answers } : {}),
          ...(state.intent ? { intent: state.intent as GoalIntent } : {}),
          onIntent: (declared) => {
            state.intent = { change: [...declared.change], content: declared.content };
            void saveRunState(state);
          },
          ...(state.maxTurns ? { maxTurns: state.maxTurns } : {}),
          ...(state.conversationPath ? { conversationPath: state.conversationPath } : {}),
          ...(isEphemeralDelivery(origin) ? { temporaryChat: true } : {}),
          ...(uploads?.length ? { attachments: uploads } : {}),
          ...(attachedFiles.length ? { attachedFiles } : {}),
          ...(state.replyTo ? { replyTo: state.replyTo } : {}),
          ...(state.recentChat?.length ? { recentChat: state.recentChat } : {}),
          ...(state.chatRecap ? { chatRecap: true as const } : {}),
          ...(state.linkedPage ? { linkedPage: state.linkedPage } : {}),
          ...(state.withheldConnectors?.length ? { withheldConnectors: state.withheldConnectors } : {}),
          signal: controller.signal,
          ...(origin === 'app' ? { userNotes: { take: () => takeNotes(runId), waiting: () => notesWaiting(runId) } } : {}),
          getContextTokens: getByokContextTokensForUrl,
          onConfirm: buildAgentConfirm(deps.getMainWin, strings, origin, runId),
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
          ...(origin === 'bot' ? { phoneChat: true } : {}),
          drawImage: agentPictureDrawer(state),
          searchImages: agentImageFinder(state),
          keepPictures: agentPictureKeeper(state),
          keepDisplayText: keepLyrics,
          keepVideoList: (link) => { state.videoList = link; },
          keepDocuments: agentDocumentKeeper(state, { transient: origin === 'bot', inPlace: readAnywhere && origin !== 'bot' }),
          ownFiles: () => [...(state.attachments ?? []), ...(state.workingCopies ?? []), ...(state.documents ?? [])],
          ...(readAnywhere ? { readAnywhere: true } : {}),
          exportFile: agentFileExporter(state, { readsFiles: baseScope.skills.includes('file_read'), readAnywhere }, { transient: origin === 'bot' }),
          onSaveFlow: async (flow) => recordFlow(await flowManager.saveGeneratedFlow(flow)),
          ...(origin === 'app' ? { onEnableFlow: (flowId: string) => flowManager.enableFlowFromAgent(flowId) } : {}),
          onReplaceFlow: async (flow) => recordFlow(await flowManager.replaceFlowFromAgent(flow)),
          listFlows: () => flowManager.getAll(),
          onRunFlow: (flowId) => flowManager.queueExecution(flowId, undefined, origin === 'bot' ? 'bot' : 'ui'),
          ...(conversationFlows.length > 0 ? { conversationFlows } : {}),
          onFlowBuild: (event) => sendBuildEvent(runId, event, strings),
          ...(connectors.length > 0 && !onlyBases ? { mcpServerIds: connectors } : {}),
          ...(state.connectors === 'none' || onlyBases ? { noConnectors: true } : {}),
          ...(request.allowedMcpServerIds ? { allowedMcpServerIds: request.allowedMcpServerIds } : {}),
          ...(pageReadersOff || request.deniedMcpServerIds
            ? { deniedMcpServerIds: [...(pageReadersOff ? ANY_PAGE_CONNECTOR_IDS : []), ...(request.deniedMcpServerIds ?? [])] }
            : {}),
        },
      ));

      state.usage = usage;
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

      const footer = buildActionFooter(actions, (key, vars) => t(strings, key, vars));
      const sourced = withSourcesSection(answer, outcome.sources, t(strings, 'search.output.sources'));
      const unread = unreadPageAsked(state.goal, state.turns, outcome.completion);
      const answered = withCompletionNotice(sourced, unread
        ? t(strings, 'agent.page.needsSignIn', { url: unread })
        : completionNotice(outcome.completion, (key, vars) => t(strings, key, vars)));
      const finalAnswer = writesAllFailed(outcome.writes) && !footer
        ? withWriteFailureNotice(
          answered,
          outcome.writes,
          t(strings, 'agent.writes.allFailed', { count: String(outcome.writes.attempted) }),
        )
        : withActionFooter(answered, footer);
      const pictures = runPictures(state);
      const documents = runDocuments(state, undefined, undefined, readAnywhere && origin !== 'bot');
      const videoList = state.videoList && !lyricsReplies.size
        ? await agentVideoList(state.videoList, finalAnswer, {
          buttons: request.videoListButtons !== false && currentLinkSiteFilter()('youtube'),
          withFiles: pictures.length + documents.length > 0,
          signal: controller.signal,
        })
        : null;

      const ephemeral = isEphemeralDelivery(origin);
      state.status = 'done';
      delete state.pendingLyrics;
      state.result = { title: outcome.title, content: finalAnswer, completion: outcome.completion };
      state.updatedAt = new Date().toISOString();
      emit({ kind: 'done', title: outcome.title });
      if (ephemeral) await deleteRunState(runId);
      else await saveRunState(state);
      const delivered = await deliver({
        prompt: deliveredPrompt,
        title: outcome.title,
        answer: videoList ? videoListAnswer(videoList) : finalAnswer,
        resolvedTarget: providerUrl,
        strings,
        origin,
        command,
        conversationPath: state.conversationPath,
        usage,
        attachments: turnAttachments,
        ...(ephemeral || state.turns.length === 0 ? {} : { runId }),
        ...(memoryNotes.length > 0 ? { memoryNotes } : {}),
        recap: recapFor(recapLine),
        pictures,
        documents,
        ...(videoList ? { buttons: videoListTurnButtons(videoList) } : {}),
        ...(lyricsReplies.size ? { displayText: lyricsDisplay(lyricsOnly ? '' : finalAnswer, lyricsReplies) } : {}),
      });
      return { ...delivered, ...(usedWeb ? { usedWeb } : {}), ...(videoList ? { videoList } : {}) };
    } catch (err: unknown) {
      const aborted = controller.signal.aborted;
      if (!aborted) controller.abort();
      const message = aborted
        ? t(strings, 'agent.error.cancelled')
        : agentFailureText(err, strings, command, providerUrl);
      const raw = err instanceof Error ? err.message : String(err);
      const detail = !aborted && raw !== message ? raw : undefined;
      state.status = aborted ? 'cancelled' : 'failed';
      state.error = message;
      state.errorDetail = detail;
      state.failure = agentFailureRecord(err, aborted);
      const spent = usageSpentBy(err);
      if (spent && (spent.input > 0 || spent.output > 0)) state.usage = spent;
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

  const run = (taskId?: string): Promise<AgentRunOutcome> => withLogTag(runLogTag(runId), () => publicWebOnlyIf(origin === 'bot' || isBotRun(state), () => runInMetricDomain('agent', async () => {
    const alreadyCounted = state.metricCounted === true;
    const result = withUnreadNotes(await attempt(taskId));
    const outcome = alreadyCounted ? null : agentRunMetricOutcome(result, state);
    if (outcome) noteRunOutcome('agent', outcome);
    if (outcome && outcome !== 'success') {
      state.metricCounted = true;
      await saveRunState(state);
    }
    return result;
  })));

  if (origin === 'app') openNotes(runId);
  const withUnreadNotes = (result: AgentRunOutcome): AgentRunOutcome => {
    const unread = closeNotes(runId);
    return unread.length > 0 ? { ...result, unreadNotes: unread } : result;
  };

  return busyUntilSettled(state.conversationPath, 'agent', flowManager.enqueueExternalTask(
    `/${command} ${summarizeGoal(goal)}`,
    run,
    (err) => {
      unregisterRun(runId);
      return withUnreadNotes({ success: false, error: agentFailureText(err, strings, command, providerUrl) });
    },
    runId,
    undefined,
    state.conversationPath,
  ), runId);
}

async function adoptRunConversation(state: AgentRunState): Promise<void> {
  if (!state.conversationPath) return;
  const found = await resolveConversationPath({ path: state.conversationPath, id: state.conversationId });
  if (!found) return;
  state.conversationPath = found;
  const id = await conversationIdAt(found);
  if (id) state.conversationId = id;
}
