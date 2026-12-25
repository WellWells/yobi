import { stashRoot } from '../attachmentStash';
import { botMediaTempDir } from '../botChat/mediaTemp';
import { chatMediaDir } from '../chatMedia';
import { limitsAgentFiles } from '../../shared/agentAccess';
import { logAccess, logPolicy } from '../flow/agent/agentAccessLog';
import { agentAccess, withRunAttachments } from '../flow/agent/agentAccess';
import { agentReadFilter } from '../flow/agent/agentSandbox';
import { ANY_PAGE_CONNECTOR_IDS, BUILTIN_LYRICS_SERVER_ID, BUILTIN_TRANSLATE_SERVER_ID, readsAnyPage } from '../../shared/builtinConnectors';
import type { LinkSiteFilter } from '../../shared/linkRecognition';
import { BUILTIN_AGENT_COMMAND, IPC } from '../../shared/types';
import type { AgentPendingFlow, AgentRunState, AgentTraceEvent, AgentTracePayload, AgentTurnRecord, FlowDefinition } from '../../shared/types';
import { placeLineOf } from '../../shared/placeLine';
import { conversationFlowRefs } from '../flow/flowEdit';
import { compactPreview } from '../../shared/textBudget';
import { keptAttachmentPaths } from './turnAttachments';
import { lyricsTranslationIntent } from '../../shared/lyricsTranslation';
import { lyricsCommandInput, naturalLyricsInput } from '../../shared/lyricsInput';
import { lyricsVerdict, shownLyricsSong, withdraws, type LyricsSong } from './lyricsShown';
import { runUrlShortcut } from './urlShortcut';
import { resolveAnalysisTarget } from '../linkAnalysis';
import { currentLinkSiteFilter, mapsLinksRecognized } from '../linkRecognition';
import { placeReplyTo, placeTurnMedia, placeTurnOf, placeTurnShown } from '../maps/placeReply';
import { linkRequestText } from '../botChat/wakeWord';
import { botPageAnalyzeLinkOf, pageForwardOf, readBotRunPage } from '../pageRead/botPageLink';
import { pageForwardMessage } from '../botChat/pageForward';
import { getTempChatConversation } from '../tempChat';
import { sendLog, sendToRenderer } from '../helpers';
import { runLogTag, withLogTag } from '../logScope';
import { agentFailureRecord } from './agentFailureRecord';
import { buildCombinedPromptFromPrefs, getLangCache, t } from '../i18n';
import { agentPromptPrefs, agentRunIsOwner, prefsReshapeAnswers, renderAgentPrefsBlock, spokenPrefsBlock } from './agentPrefs';
import { getByokContextTokensForUrl } from '../providers/byokModelLimits';
import { runAgent } from '../flow/agent/agentEngine';
import { closeNotes, notesWaiting, openNotes, takeNotes } from '../flow/agent/runNotes';
import { sendBuildEvent } from '../flow/flowBuildBroadcast';
import { extractRecapLine } from './recapLine';
import { readableKnowledge, missingSelectedLibrary, knowledgeEntriesFor, knowledgeOnlyBases, knowledgeOnlyRules } from '../flow/agent/agentKnowledge';
import { agentRecapParts } from './recapPrompt';
import type { ActionRecord, EvidenceSnapshot } from '../flow/agent/evidenceLedger';
import type { GoalIntent } from '../flow/agent/actionGate';
import { loadConversation } from './conversationStore';
import {
  BOT_TOOL_SCOPE, FULL_TOOL_SCOPE, WEB_TOOL_SCOPE, isWebTool, withDocumentCapability,
  withHotelReviewCapability, knowledgeOnlyScope, withKnowledgeCapability, withPictureCapability,
  withWebCapability,
} from '../flow/agent/agentTools';
import { agentDocumentKeeper, agentFileExporter, runDocuments } from './agentDocuments';
import { chartKeeper, runCharts } from './agentCharts';
import { agentVideoList, videoListAnswer, videoListTurnButtons } from './agentVideoList';
import { attachedFileNames, isOfficeAttachment, modelUploads, officeWorkingCopies } from './agentWorkingCopies';
import type { FlowSaveRequest } from '../flow/agent/agentBuiltins';
import { buildAgentConfirm, connectorApprovalText, shellApprovalText } from './agentConfirm';
import { addTrustedShellCommands, trustedShellCommands } from './trustedCommands';
import { flowApprovalText } from './flowApprovalText';
import { botRunRecipients } from '../flow/botRecipientDirectory';
import { numberedQuestion } from '../flow/agent/shellApproval';
import { measureTokens } from '../tokenMeter';
import { usageSpentBy } from '../tokenSpent';
import type { AgentProgress, McpConfirmRequest, ShellConfirmRequest } from '../flow/agent/agentEngine';
import { askedOfRun, deleteRunState, isBotRun, readRunConnectors, registerRun, saveRunState, unregisterRun } from '../flow/agent/agentRunStore';
import { askerLocale, inAskerLanguage } from '../askerLanguage';
import { publicWebOnlyIf } from '../net/publicWebScope';
import { currentWebCaller } from '../webClient/webCaller';
import { heldFileFlow } from '../webClient/webGuards';
import { mayRunFromChat, onlyAtComputer } from '../flow/agent/agentFlowRun';
import { agentMemoryBlock, resolveAgentMemory, settleAgentMemory } from './agentMemory';
import { noteRunOutcome, runInMetricDomain } from '../llmMeter';
import { agentRunMetricOutcome } from './agentRunMetrics';
import { busyUntilSettled, markConversationBusy } from '../conversationBusy';
import { conversationIdAt, resolveConversationPath } from '../conversationIndex';
import { config } from '../config';
import { languageForLocale } from '../../shared/localeLanguage';
import { answerScript } from '../../shared/answerLanguage';
import { agentImageFinder, agentPictureDrawer, agentPictureKeeper, runPictures } from './agentPictures';
import type { AgentRunDeps, AgentRunRequest, AgentRunOutcome } from './agentRunRequest';
import { agentFailureText, changesMade, finishedAnswerText, finishedRecap, progressText } from './agentRunText';
import { loadPriorRuns, conversationRecap, PRIVATE_STEP, stepsOfRun, priorEvidenceOf } from './agentPriorRuns';
import type { PriorRuns } from './agentPriorRuns';
import { lyricsDisplay, isEphemeralDelivery, deliverResult } from './agentDelivery';
import type { DeliverArgs } from './agentDelivery';

export type { AgentRunDeps, AgentRunWatch, AgentRunRequest, AgentRunOutcome } from './agentRunRequest';
export { progressText } from './agentRunText';

function summarizeGoal(goal: string): string {
  return compactPreview(goal, 96);
}

export function executeAgentRun(deps: AgentRunDeps, request: AgentRunRequest): Promise<AgentRunOutcome> {
  const { state, resumeFrom, strings } = request;
  const origin = request.origin ?? 'app';
  const deliveredPrompt = request.deliveredPrompt ?? askedOfRun(state).prompt;
  const flowManager = deps.flowManager;
  if (!flowManager) return Promise.resolve({ success: false, error: t(strings, 'agent.error.unavailable') });
  const web = origin === 'app' ? currentWebCaller() : undefined;
  if (origin === 'app') {
    if (web) state.phone = true;
    else delete state.phone;
  }
  const reviewedHere = (flow: FlowDefinition): boolean =>
    web !== undefined && !mayRunFromChat({ ...flow, enabled: false }, { owner: true });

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
    const earlierActions = state.evidence?.actions?.length ?? 0;
    try {
      const before = state.conversationPath;
      await adoptRunConversation(state);
      if (state.conversationPath && state.conversationPath !== before) {
        releaseFound = markConversationBusy(state.conversationPath, 'agent', runId);
      }
      const report = (progress: AgentProgress): void => {
        const text = progressText(progress, strings);
        if (taskId) flowManager.setQueueTaskProgress(taskId, request.asker ? progressText(progress, getLangCache()) : text);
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
      if (state.attachments?.length) {
        const filter = limitsAgentFiles(agentAccess()) ? await agentReadFilter() : undefined;
        for (const file of state.attachments) {
          const reason = await filter?.(file) ?? 'allowed';
          logAccess('attachment', reason, { target: file });
          if (reason !== 'allowed') {
            throw new Error(t(strings, 'agent.error.restrictedAttachment'));
          }
        }
      }
      if (state.attachments?.length && !isEphemeralDelivery(origin)) {
        const kept = await keptAttachmentPaths(state.attachments, false);
        state.attachments = state.attachments.map((file, index) => kept[index] || file);
      }
      const turnAttachments = askedOfRun(state).attachments;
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
      const translation = !resumeFrom?.length && !turnAttachments.length ? lyricsTranslationIntent(goal, askerLocale()) : null;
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
      const lyricInput = canFindLyrics && !request.modelNamed && !resumeFrom?.length && !turnAttachments.length && !state.replyTo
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

      const answerPrefs = request.asker?.prefs ?? agentPromptPrefs(await agentRunIsOwner(origin, request.memory));

      const placeText = origin === 'bot' ? linkRequestText(goal).trim() : goal.trim();
      const placeLine = mapsLinksRecognized() && !resumeFrom?.length && !state.attachments?.length && !state.replyTo
        && !state.knowledgeOnly && !pageReadersOff
        ? placeLineOf(placeText)
        : null;
      const placeReply = placeLine && !request.modelNamed ? await placeReplyTo(placeText, strings, controller.signal) : null;
      if (placeReply) {
        const { title, answer, source, place } = placeTurnOf(placeReply, strings);
        const { media, widgets } = origin === 'bot' ? { media: await placeTurnMedia(placeReply, controller.signal), widgets: [] } : await placeTurnShown(placeReply, controller.signal);
        controller.signal.throwIfAborted();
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
          ...(widgets.length > 0 ? { widgets } : {}),
        });
        return {
          ...delivered,
          usedWeb: true,
          ...(placeReply.kind === 'card' ? { placeCard: placeReply.card } : { pictureUrls: placeReply.urls }),
        };
      }

      const botLinks = origin === 'bot' && !placeLine && !pageReadersOff && !state.knowledgeOnly && !resumeFrom?.length && !state.attachments?.length;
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

      const readsLink = placeLine !== null
        || (!state.knowledgeOnly && (state.web !== false || analyzeLink) && connectors.length === 0);
      if (readsLink && !resumeFrom?.length && !state.attachments?.length && !state.replyTo && !state.linkedPage) {
        report({ stage: 'thinking' });
        const { result: shortcut, usage: shortcutUsage } = await measureTokens(
          () => runUrlShortcut(placeLine ? placeText : analyzeLink ?? goal, providerUrl, flowManager.getExecutorDeps(), strings, controller.signal, {
            mapQuestions: request.linkQuestions === true,
            ...(request.modelNamed ? { preserveTarget: true } : {}),
            ...(request.modelOnly ? { onlyTarget: true } : {}),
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
      const priorEvidence = priorEvidenceOf(prior, state);
      const conversationFlows = conversationFlowRefs([...prior.runs, ...(resuming ? [state] : [])], () => flowManager.getAll());
      const recordFlow = (saved: FlowDefinition): FlowDefinition => {
        state.flows = [...(state.flows ?? []).filter((ref) => ref.id !== saved.id), { id: saved.id, name: saved.name }];
        void saveRunState(state);
        return saved;
      };
      const previousActions = (state.evidence?.actions ?? []) as ActionRecord[];
      const persistEvidence = (evidence: EvidenceSnapshot, actions: readonly ActionRecord[]): void => {
        state.evidence = { facts: evidence.facts, actions: [...previousActions, ...actions] };
      };
      const flowsInChat = origin === 'bot' ? request.flowsInChat : undefined;
      const flowRecipients = flowsInChat ? await botRunRecipients(flowsInChat) : undefined;
      const memory = await resolveAgentMemory(origin, request.memory);
      const userMemory = agentMemoryBlock(memory);
      const prefsBlock = request.spoken ? spokenPrefsBlock(answerPrefs) : answerPrefs ? renderAgentPrefsBlock(answerPrefs) : '';
      const recap = origin === 'app'
        ? agentRecapParts(await conversationRecap(state, origin).catch(() => undefined))
        : null;

      const { reply } = state;
      const uncopied = state.workingCopies === undefined ? state.attachments : reply && !reply.copied ? turnAttachments : undefined;
      if (config.officeConnectorEnabled && uncopied?.some(isOfficeAttachment)) {
        state.workingCopies = [...(state.workingCopies ?? []), ...await officeWorkingCopies(uncopied)];
        if (reply) reply.copied = true;
        void saveRunState(state);
      }
      const baseScope = request.toolScope ?? (origin === 'bot' ? BOT_TOOL_SCOPE : web ? WEB_TOOL_SCOPE : FULL_TOOL_SCOPE);
      const readAnywhere = request.readAnywhere === true;
      const attachedFiles = await attachedFileNames(state.attachments, state.workingCopies);
      const uploads = modelUploads(providerUrl, state.attachments && [...new Set([...turnAttachments, ...state.attachments])]);
      const candidates = knowledgeEntriesFor(
        request.toolScope ? (request.toolScope.knowledge ?? []).map((entry) => entry.id) : origin === 'bot' ? [] : 'all',
        state.knowledgeIds ?? [],
        state.goal,
      );
      const selected = state.knowledgeOnly ? state.knowledgeIds ?? [] : candidates.filter((kb) => kb.picked).map((kb) => kb.id);
      const knowledge = limitsAgentFiles(agentAccess()) ? await readableKnowledge(candidates, selected) : candidates;
      if (missingSelectedLibrary(selected, candidates, knowledge)) {
        throw new Error(t(strings, 'agent.error.restrictedKnowledge'));
      }
      const onlyBases = knowledgeOnlyBases(state, knowledge);

      const inLocale = request.asker?.answerInLocale ?? config.syncSystemLanguageToModel;
      const { result: outcome, usage } = await measureTokens(() => runAgent(
        goal,
        providerUrl,
        { ...flowManager.getExecutorDeps(), ...chartKeeper(state), drawsWidgets: origin === 'app' },
        {
          onProgress,
          onTrace: emit,
          onTurn,
          saveEvidence: (evidence) => {
            persistEvidence(evidence, evidence.actions);
            return saveRunState(state);
          },
          resumeFrom,
          resumePlan: state.plan,
          runId,
          ...(origin === 'bot' ? { unattended: true, ...(request.bot ? { bot: request.bot } : {}) } : {}),
          ...(web ? { phone: true } : {}),
          ...(prefsBlock ? { answerPrefs: prefsBlock } : {}),
          ...(request.spoken || prefsReshapeAnswers(answerPrefs) ? { prefsReshapeAnswers: true } : {}),
          ...(request.spoken || request.noQuestions ? { noQuestions: true } : {}),
          ...(inLocale ? { answerLanguage: languageForLocale(askerLocale()) } : {}),
          ...(answerScript(goal, askerLocale(), inLocale) !== 'latin' ? { rejectLatinDoing: true } : {}),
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
          onConfirm: buildAgentConfirm(deps.getMainWin, strings, origin, runId, web),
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
              connectorApproval: (req: McpConfirmRequest) => connectorApprovalText(req, strings, request.bot),
              ...(request.connectorChangesInChat === true ? {} : { connectorApprovalServers: request.connectorChangesInChat }),
            }
            : {}),
          ...(flowsInChat
            ? {
              flowApproval: { hold: { owner: flowsInChat.owner, asker: flowsInChat.requester }, text: (req: FlowSaveRequest) => flowApprovalText(req, strings, request.bot) },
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
          ...(request.ownConversations === true
            ? { ownConversations: () => (state.conversationPath ? { current: state.conversationPath } : {}) }
            : {}),
          exportFile: agentFileExporter(state, { readsFiles: baseScope.skills.includes('file_read'), readAnywhere }, { transient: origin === 'bot' }),
          onSaveFlow: async (flow) => recordFlow(await flowManager.saveGeneratedFlow(flow)),
          ...(origin === 'app' ? { onEnableFlow: (flowId: string) => flowManager.enableFlowFromAgent(flowId) } : {}),
          onReplaceFlow: async (flow) => recordFlow(await flowManager.replaceFlowFromAgent(reviewedHere(flow) ? { ...flow, enabled: false } : flow)),
          listFlows: () => flowManager.getAll(),
          onRunFlow: async (flowId, inputs) => {
            const flow = flowManager.getAll().find(({ id }) => id === flowId);
            if (web && flow && (onlyAtComputer(flow) || await heldFileFlow(flow))) throw new Error(t(strings, 'web.refused.here'));
            const runInputs = Object.keys(inputs).length > 0 ? inputs : undefined;
            return flowManager.queueExecutionWithId(flowId, undefined, origin === 'bot' && !web ? 'bot' : 'ui', undefined, controller.signal, runInputs).result;
          },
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
          runId,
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

      const told = [...previousActions, ...actions];
      const finalAnswer = finishedAnswerText(answer, outcome, told, state, strings);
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
        recap: recapFor(finishedRecap(recapLine, outcome, told, strings)),
        pictures,
        documents,
        ...await runCharts(state, finalAnswer),
        ...(videoList ? { buttons: videoListTurnButtons(videoList) } : {}),
        ...(lyricsReplies.size ? { displayText: lyricsDisplay(lyricsOnly ? '' : finalAnswer, lyricsReplies) } : {}),
      });
      return { ...delivered, ...(usedWeb ? { usedWeb } : {}), ...(videoList ? { videoList } : {}) };
    } catch (err: unknown) {
      const aborted = controller.signal.aborted;
      if (!aborted) controller.abort();
      const made = aborted ? changesMade(state.evidence?.actions?.slice(earlierActions), strings) : [];
      const message = aborted
        ? [t(strings, 'agent.error.cancelled'), ...made].join('\n')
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
      return { success: false, error: message, ...(made.length > 0 ? { madeChanges: true as const } : {}) };
    } finally {
      releaseFound();
      unregisterRun(runId);
    }
  };

  const run = (taskId?: string): Promise<AgentRunOutcome> => withLogTag(runLogTag(runId), () => publicWebOnlyIf(origin === 'bot' || isBotRun(state), () => inAskerLanguage(request.asker && { locale: request.asker.locale, strings }, () => runInMetricDomain('agent', async () => {
    const alreadyCounted = state.metricCounted === true;
    logPolicy(origin, request.readAnywhere === true);
    const result = withUnreadNotes(await withRunAttachments({
      files: () => state.attachments ?? [],
      roots: () => [stashRoot(), botMediaTempDir(), chatMediaDir()],
    }, () => attempt(taskId)));
    const outcome = alreadyCounted ? null : agentRunMetricOutcome(result, state);
    if (outcome) noteRunOutcome('agent', outcome);
    if (outcome && outcome !== 'success') {
      state.metricCounted = true;
      await saveRunState(state);
    }
    return result;
  }))));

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
