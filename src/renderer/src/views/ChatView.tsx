import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Stack } from '@mantine/core';
import { FilePlus, Paperclip } from 'lucide-react';
import { Sidebar } from '../components/Sidebar';
import { SidebarDrawer } from '../components/SidebarDrawer';
import { closeSidebarDrawer } from '../store/sidebarDrawerStore';
import { useLayoutMode } from '../hooks/useLayoutMode';
import { useHandheld } from '../hooks/useHandheld';
import { useNarrowWindow } from '../hooks/useNarrowWindow';
import { MarkdownView } from '../components/MarkdownView';
import { ConversationExportDialog } from '../components/chat/ConversationExportDialog';
import { FileHeaderBar } from '../components/chat/FileHeaderBar';
import { useOpenFileTitle } from '../components/chat/headerMenu/useOpenFileTitle';
import { ConversationInfoDialog } from '../components/chat/ConversationInfoDialog';
import { ConversationHistoryDialog } from '../components/chat/ConversationHistoryDialog';
import { ConversationOpening } from '../components/chat/ConversationOpening';
import { COMPOSER_MAX_WIDTH } from '../components/chat/ComposerLayout';
import { PromptInputArea, type PromptInputAreaHandle } from '../components/chat/PromptInputArea';
import { WelcomeHints, WelcomeScreen } from '../components/chat/WelcomeScreen';
import { IncognitoHints, IncognitoWelcome } from '../components/chat/IncognitoWelcome';
import { ChatHeaderRow, ChatPageContext } from '../components/chat/ChatHeaderRow';
import { TempChatToggle } from '../components/chat/TempChatToggle';
import { FileDragArea, FileDropZone } from '../components/chat/FileDropZone';
import { LoginRequiredDialog } from '../components/chat/LoginRequiredDialog';
import { ShareLinkDialog } from '../components/chat/ShareLinkDialog';
import { stockChartsOf } from '../../../shared/stockChart';
import { weatherChartsOf } from '../../../shared/weatherChart';
import { widgetsOf } from '../../../shared/widgets/turnWidgets';
import { buildShareMarkdown, isFailedTurn } from '../../../shared/conversationDoc';
import { isKbCitationUrl, kbConnectorId } from '../../../shared/knowledgeBase';
import { conversationPlainMarkdown } from '../../../shared/conversationPlain';
import { isNotionDoc } from '../../../shared/notion/notionDoc';
import { isWebClient } from '../utils/webClient';
import { conversationAliases } from '../utils/parseMarkdownBlocks';
import { withQuotedContext } from '../utils/composerQuotes';
import { loadAgentDefault, saveAgentDefault } from '../utils/composerDefaults';
import { useShallow } from 'zustand/react/shallow';
import { NEW_CONVERSATION_KEY, useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { useGlobalHotkeys } from '../hooks/useGlobalHotkeys';
import { usePromptAttachments } from '../hooks/usePromptAttachments';
import { useRegionCaptureIntake } from '../hooks/useRegionCaptureIntake';
import { useCaptureExport, type ExportToast } from '../hooks/useCaptureExport';
import { hideAppNotices, showAppNotice } from '../hooks/useUiNotifications';
import { useExportSettingsStore } from '../store/exportSettingsStore';
import type { CaptureFormat, CaptureTurn, FailedTurnDropResult, PromptRewindResult } from '../../../shared/types';
import type { PromptEditSubmit } from '../components/chat/UserBubble';
import { retryRouteFor, retryUsesComposerModel, type FailedTurnRetry } from '../utils/failedTurnRetry';
import { useRewriteTask } from '../hooks/useRewriteTask';
import { IMAGE_TOOLS_FLOW_ID } from '../../../shared/imageChat';
import { parseImageCommand } from '../../../shared/imageTools';
import { builtinChatCommand, imageChatCommand, turnCommandLine, type ChatCommand } from '../hooks/useChatCommands';
import { useSlashCommands } from '../hooks/useSlashCommands';
import { useChatCommandRunner } from '../hooks/useChatCommandRunner';
import { useWaitingQuestion } from '../hooks/useWaitingQuestion';
import { useAgentRunner } from '../hooks/useAgentRunner';
import { needComposerLists } from '../hooks/composerLists';
import { useConversationConnectors, webForRun } from '../hooks/useConversationConnectors';
import { composerConnectors } from '../../../shared/connectorKeywords';
import { BUILTIN_LYRICS_SERVER_ID } from '../../../shared/builtinConnectors';
import { lyricsTranslationIntent } from '../../../shared/lyricsTranslation';
import { lyricsCommandInput, naturalLyricsInput } from '../../../shared/lyricsInput';
import { parseMcpCommandFlowId } from '../../../shared/mcpCommand';
import { useAgentRunStore } from '../store/useAgentRunStore';
import { useConversationTurns } from '../hooks/useConversationTurns';
import { showText } from '../hooks/openConversationFile';
import { ConversationView } from './chat/ConversationView';
import { DocumentView } from './document/DocumentView';
import { CitedFileArea } from './knowledge/CitedFileArea';
import { KB_REGION_FOCUS, KnowledgeHeader, KnowledgePage } from './knowledge/KnowledgePage';
import { importIntoKnowledgeBase } from './knowledge/knowledgeImport';
import { useKnowledgeStore } from '../store/useKnowledgeStore';
import { quoteIntoAssistant } from './document/docAssistantActions';
import { openCitedFile } from '../store/citedFileStore';
import { useDocAssistantStore } from '../store/docAssistantStore';
import { OpenKbCitationContext, openKbCitationInProgram } from '../utils/kbCitationLink';
import { openFocusTarget } from '../utils/openFocus';
import type { PendingOpenFocus } from '../utils/openFocus';
import { shouldShowConversationView } from './chat/conversationViewRouting';
import { RecapLine } from '../components/chat/RecapLine';
import { RecapButton } from '../components/chat/RecapButton';
import { useConversationRecap } from '../hooks/useConversationRecap';
import { useFormatTime } from '../hooks/useFormatTime';
import { ConversationSearchOverlay } from '../components/chat/ConversationSearchOverlay';
import { ConversationFindBar } from '../components/chat/ConversationFindBar';
import { useConversationFindStore } from '../store/conversationFindStore';
import { useShortcutAction } from '../shortcuts/useShortcutAction';
import { SelectionTools } from '../components/chat/SelectionTools';
import { RewriteCardHost } from '../components/chat/RewriteCardHost';
import { TranslateConversationMenu } from '../components/chat/translate/TranslateConversationMenu';
import { ConversationTranslateStrip } from '../components/chat/translate/ConversationTranslateStrip';
import { useTranslateStore } from '../store/translateStore';
import { agentApi, botApi, fileApi, settingsApi, clipboardApi } from '../api/electronApi';
import { useComposerStop } from '../hooks/useComposerStop';
import { useReturnedSends } from '../hooks/useReturnedSends';
import { sendOrInterject } from '../utils/agentInterject';
import { heldFor, sendHeld, sendOrigin, type SendOrigin } from '../utils/sendOrigin';
import { useChatModel } from '../hooks/useChatModel';
import { chatModeForCapabilities, type ChatMode } from '../config/chatModes';
import { BUILTIN_AGENT_FLOW_ID, BUILTIN_NEW_FLOW_ID, BUILTIN_RECAP_FLOW_ID } from '../../../shared/types';
import type { ConversationDoc } from '../../../shared/conversationDoc';
import { desktopAnalyzeIdFor, xAnalyzeInput } from '../../../shared/builtinFlows';
import { fillTemplate } from '../../../shared/fillTemplate';
import { placeLineOf } from '../../../shared/placeLine';

const FIND_PREFILL_MAX = 200;
const ABOVE_COMPOSER = { w: '100%', maw: COMPOSER_MAX_WIDTH, mx: 'auto', px: 12 } as const;

const EMPTY_CONVERSATION: ConversationDoc = {
  title: null, provider: null, time: null, thread: { v: 1 }, turns: [],
};

export const ChatView: React.FC = React.memo(() => {
  const { selectedFile, fileContent, parsedBlocks, conversation, tempChatMode, tempChatContent, tempChatBlocks, tempChatConversation } = useAppStore(
    useShallow((s) => ({
      selectedFile: s.selectedFile,
      fileContent: s.fileContent,
      parsedBlocks: s.parsedBlocks,
      conversation: s.conversation,
      tempChatMode: s.tempChatMode,
      tempChatContent: s.tempChatContent,
      tempChatBlocks: s.tempChatBlocks,
      tempChatConversation: s.tempChatConversation,
    })),
  );
  const layoutMode = useLayoutMode();
  const { setFileContent, selectFile, zoomInMarkdown, zoomOutMarkdown, resetMarkdownZoom } = useAppStore(
    useShallow((s) => ({
      setFileContent: s.setFileContent,
      selectFile: s.selectFile,
      zoomInMarkdown: s.zoomInMarkdown,
      zoomOutMarkdown: s.zoomOutMarkdown,
      resetMarkdownZoom: s.resetMarkdownZoom,
    })),
  );
  const t = useI18nStore((s) => s.t);
  const pendingNewTurns = useAppStore((s) => (s.pendingTurns[NEW_CONVERSATION_KEY] ?? []).length);
  const pendingSelectedTurns = useAppStore((s) => (s.pendingTurns[s.selectedFile?.path ?? ''] ?? []).length);

  const recapConversation = selectedFile ? conversation : (tempChatMode ? tempChatConversation : null);
  const conversationRecap = useConversationRecap({
    path: selectedFile?.path ?? NEW_CONVERSATION_KEY,
    conversation: recapConversation,
    pendingCount: selectedFile ? pendingSelectedTurns : pendingNewTurns,
  });
  const hasRecapTarget = (recapConversation?.turns.length ?? 0) > 0;
  const showRecapNow = conversationRecap.showNow;
  const formatTime = useFormatTime();

  const activeModelUrl = useAppStore((s) => s.aiUrl);
  const {
    ready: choicesReady,
    listsMissing,
    knowledgeGone,
    connectors,
    activeIds: activeConnectorIds,
    web,
    webOff,
    toggleWeb,
    setWeb,
    optOutWeb,
    agent,
    setAgent,
    knowledgeOnly,
    setKnowledgeOnly,
    knowledgeFiles,
    setKnowledgeFiles,
    discloseAll: discloseConnectors,
    toggle: toggleConnector,
    remove: removeConnectors,
    clear: clearConnectors,
    replace: replaceConnectors,
  } = useConversationConnectors();
  const chatMode = useMemo<ChatMode>(
    () => chatModeForCapabilities(agent, web, activeConnectorIds),
    [agent, web, activeConnectorIds],
  );
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [infoDialogOpen, setInfoDialogOpen] = useState(false);
  const [historyDialogOpen, setHistoryDialogOpen] = useState(false);
  const translatingConversation = useTranslateStore((s) => s.conversation !== null);
  const sharingDocument = Boolean(fileContent && isNotionDoc(fileContent));
  const languagePacks = useI18nStore((s) => s.localeTranslations);
  const shareMarkdown = useMemo(
    () => (sharingDocument ? conversationPlainMarkdown(fileContent ?? '', { unsupported: t('notion.block.unsupported') }) : buildShareMarkdown(fileContent ?? '', conversationAliases(), {
      question: (index) => fillTemplate(t('share.turnHeading'), { n: String(index) }),
      answer: (provider) => (provider
        ? fillTemplate(t('share.answerBy'), { provider })
        : t('share.answer')),
      intro: (provider, turns) => fillTemplate(t(provider ? 'share.introWith' : 'share.intro'), {
        provider: provider || '',
        count: String(turns),
      }),
    })),
    [fileContent, sharingDocument, t, languagePacks],
  );

  const setExportToast = useCallback((toast: ExportToast): void => {
    if (!toast) {
      hideAppNotices();
      return;
    }
    showAppNotice({
      message: toast.message,
      level: toast.level,
      filePath: toast.filePath,
    });
  }, []);

  const needLists = useCallback(async (): Promise<boolean> => {
    const here = await needComposerLists();
    if (!here) setExportToast({ message: t('chat.composer.listsUnreadable'), level: 'error' });
    return here;
  }, [setExportToast, t]);
  const mayAsk = useCallback((): boolean => {
    if (listsMissing) void needLists();
    if (!knowledgeGone) return choicesReady;
    setExportToast({ message: t('agent.error.knowledgeGone'), level: 'warning' });
    setKnowledgeOnly(false);
    return false;
  }, [choicesReady, listsMissing, needLists, knowledgeGone, setKnowledgeOnly, setExportToast, t]);

  const captureExport = useCaptureExport(setExportToast);
  const quickExportZip = useExportSettingsStore((s) => s.quick.zip);

  const handleTurnError = useCallback((message: string): void => {
    setExportToast({ message: message || t('chat.command.error'), level: 'error' });
  }, [t]);
  const { sendTurn, askApart, runShell } = useConversationTurns(handleTurnError);
  const { startRewrite } = useRewriteTask(askApart, setExportToast);

  const imageToolsEnabled = useAppStore((s) => s.imageToolsEnabled);
  useEffect(() => {
    let generation = 0;
    const refresh = (): void => {
      const current = ++generation;
      void botApi.getBuiltinCommands().then((commands) => {
        if (generation === current) useAppStore.setState({ imageToolsEnabled: commands.imageToolsEnabled !== false });
      }).catch(() => {});
    };
    refresh();
    const unsubscribe = settingsApi.onSettingsChanged(refresh);
    return () => { generation++; unsubscribe(); };
  }, []);
  const chatCommands = useSlashCommands({ hasRecapTarget, imageToolsEnabled, t });
  const webRef = useRef({ web, webOff });
  webRef.current = { web, webOff };
  const [autoWebSignal, setAutoWebSignal] = useState(0);
  const handleAgentUsedWeb = useCallback((conversationPath: string): void => {
    if ((useAppStore.getState().selectedFile?.path ?? '') !== conversationPath) return;
    if (webRef.current.web || webRef.current.webOff) return;
    setWeb(true);
    setAutoWebSignal((n) => n + 1);
  }, [setWeb]);
  const handleComposerSetWeb = useCallback((on: boolean): void => {
    if (on) setWeb(true);
    else optOutWeb();
  }, [setWeb, optOutWeb]);
  const {
    run: runAgentCommand,
    resume: resumeAgentRun,
    answer: answerAgentQuestion,
    discard: discardAgentRun,
  } = useAgentRunner(handleTurnError, handleAgentUsedWeb);

  const askAgentRef = useRef((_request: string, _conversationPath: string): void => {});
  askAgentRef.current = (request, conversationPath) => {
    const stillOpen = choicesReady && (useAppStore.getState().selectedFile?.path ?? '') === conversationPath;
    const { attached, forThisMessage } = composerConnectors(request, connectors, stillOpen ? activeConnectorIds : [], webOff);
    const scope = stillOpen ? discloseConnectors(attached) : attached;
    void runAgentCommand(request, activeModelUrl, [], [...scope, ...forThisMessage], stillOpen ? webForRun(web, webOff) : undefined, false, undefined, conversationPath);
  };
  const askAgent = useCallback((request: string, conversationPath: string): void => askAgentRef.current(request, conversationPath), []);
  const { runCommand } = useChatCommandRunner(setExportToast, askAgent);

  useWaitingQuestion(selectedFile?.path ?? '', recapConversation);

  useEffect(() => {
    void agentApi.listResumable().then((list) => useAgentRunStore.getState().setResumable(list));
  }, []);

  const handleUnknownCommand = useCallback((command: string): void => {
    setExportToast({ message: fillTemplate(t('chat.command.notFound'), { command }), level: 'warning' });
  }, [t]);

  const {
    attachments,
    unsupportedReason: attachUnsupportedReason,
    restriction: attachRestriction,
    accept: attachAccept,
    notice: attachmentNotice,
    arriving,
    addFiles,
    addFromClipboard,
    addStashed,
    room: attachmentRoom,
    restoreFiles,
    removeAttachment,
    clearAttachments,
    canUpload,
  } = usePromptAttachments(activeModelUrl, t, imageToolsEnabled);

  const promptAreaRef = useRef<PromptInputAreaHandle>(null);
  const composerStop = useComposerStop();
  useReturnedSends(promptAreaRef, restoreFiles, attachmentRoom);
  const overrideRef = useRef<{ files: string[]; from: SendOrigin } | null>(null);
  const sendApart = useCallback((from: SendOrigin, text: string, files: string[], send?: (from: SendOrigin) => boolean): void => {
    sendHeld(from, { text, files }, () => {
      overrideRef.current = { files, from };
      try {
        return send?.(from) ?? false;
      } finally {
        overrideRef.current = null;
      }
    });
  }, []);
  const contentAreaRef = useRef<HTMLDivElement>(null);
  const documentAreaRef = useRef<HTMLDivElement>(null);
  const viewMenuRef = useRef<HTMLDivElement>(null);

  const focusPromptInput = useCallback(() => {
    promptAreaRef.current?.focusPrompt();
  }, []);

  const handleNewConversation = useCallback((): void => {
    selectFile(null);
    setFileContent(null);
    clearConnectors();
    setWeb(false);
    setAgent(loadAgentDefault());
    closeSidebarDrawer();
    focusPromptInput();
  }, [selectFile, setFileContent, clearConnectors, setWeb, setAgent, focusPromptInput]);

  const knowledgeChatRequest = useAppStore((s) => s.knowledgeChatRequest);
  useEffect(() => {
    if (!knowledgeChatRequest) return;
    const id = kbConnectorId(knowledgeChatRequest);
    if (!connectors.some((connector) => connector.id === id)) return;
    useAppStore.getState().clearKnowledgeChatRequest();
    handleNewConversation();
    replaceConnectors([id]);
    setKnowledgeOnly(true);
  }, [knowledgeChatRequest, connectors, handleNewConversation, replaceConnectors, setKnowledgeOnly]);

  const openKnowledgeId = useAppStore((s) => s.openKnowledgeId);
  const knowledgeAttached = useRef<string | null>(null);
  useEffect(() => {
    if (!openKnowledgeId) {
      knowledgeAttached.current = null;
      return;
    }
    if (knowledgeAttached.current === openKnowledgeId) return;
    const id = kbConnectorId(openKnowledgeId);
    if (!connectors.some((connector) => connector.id === id)) return;
    knowledgeAttached.current = openKnowledgeId;
    clearConnectors();
    setWeb(false);
    setAgent(loadAgentDefault());
    replaceConnectors([id]);
    setKnowledgeOnly(true);
  }, [openKnowledgeId, connectors, clearConnectors, setWeb, setAgent, replaceConnectors, setKnowledgeOnly]);

  const knowledgeAskRequest = useAppStore((s) => s.knowledgeAskRequest);
  useEffect(() => {
    if (!knowledgeAskRequest || knowledgeAttached.current !== knowledgeAskRequest.kbId) return;
    useAppStore.getState().clearKnowledgeAskRequest();
    const { kbId, files } = knowledgeAskRequest;
    setKnowledgeFiles(files.length > 0 ? { [kbId]: files } : undefined);
    focusPromptInput();
  }, [knowledgeAskRequest, openKnowledgeId, setKnowledgeFiles, focusPromptInput]);

  const knowledgeFileCount = useMemo(
    () => Object.values(knowledgeFiles ?? {}).reduce((sum, files) => sum + files.length, 0),
    [knowledgeFiles],
  );
  const wholeKnowledge = useCallback(() => setKnowledgeFiles(undefined), [setKnowledgeFiles]);

  useEffect(() => {
    if (!useAppStore.getState().selectedFile) setAgent(loadAgentDefault());
  }, [setAgent]);

  const handleChangeMode = useCallback((mode: ChatMode): void => {
    if (mode === 'agent') {
      setAgent(true);
      return;
    }
    setAgent(false);
    setWeb(false);
    clearConnectors();
  }, [clearConnectors, setWeb, setAgent]);

  const handlePickMode = useCallback((mode: ChatMode): void => {
    handleChangeMode(mode);
    saveAgentDefault(mode === 'agent');
  }, [handleChangeMode]);

  const handleDiscloseConnectors = useCallback((ids: readonly string[]): readonly string[] =>
    discloseConnectors(ids), [discloseConnectors]);

  const handleDiscloseConnector = useCallback(
    (id: string): readonly string[] => handleDiscloseConnectors([id]),
    [handleDiscloseConnectors],
  );

  const handleToggleConnector = useCallback((id: string): void => {
    toggleConnector(id);
  }, [toggleConnector]);

  const openSearch = useCallback((): void => setSearchOpen(true), []);

  const {
    pendingLoginModel, askSignIn, handleAiUrlChange, handlePickModel, handleCycleModel, handleLoginConfirm, handleLoginCancel,
  } = useChatModel(activeModelUrl);

  useGlobalHotkeys({
    contentAreaRef,
    onFocusPrompt: focusPromptInput,
    onCycleModel: handleCycleModel,
    onNewConversation: handleNewConversation,
    onOpenSearch: openSearch,
    zoomInMarkdown,
    zoomOutMarkdown,
    resetMarkdownZoom,
  });

  const tempModeFocusArmed = useRef(false);
  useEffect(() => {
    if (!tempModeFocusArmed.current) {
      tempModeFocusArmed.current = true;
      return;
    }
    focusPromptInput();
  }, [tempChatMode, focusPromptInput]);

  useEffect(() => {
    setViewMenuOpen(false);
  }, [selectedFile?.path]);

  useEffect(() => hideAppNotices, [selectedFile?.path]);

  const handleSendPrompt = useCallback((text: string): boolean => {
    const override = overrideRef.current;
    if (!override && (!mayAsk() || !canUpload())) return false;
    if (askSignIn(activeModelUrl)) return false;
    const attachmentPaths = override?.files ?? attachments.map((a) => a.path).filter(Boolean);
    sendOrInterject(text, attachmentPaths.length > 0, (from) => sendTurn({
      prompt: text,
      targetUrl: activeModelUrl,
      ...(attachmentPaths.length > 0 ? { attachments: attachmentPaths } : {}),
      from,
    }), override?.from);
    if (!override && attachments.length > 0) clearAttachments();
    return true;
  }, [activeModelUrl, askSignIn, attachments, clearAttachments, sendTurn, mayAsk, canUpload]);

  const handleRunShell = useCallback((command: string): boolean => {
    runShell({ command, targetUrl: activeModelUrl });
    return true;
  }, [activeModelUrl, runShell]);

  const handleRunChatCommand = useCallback((
    command: ChatCommand,
    input: string,
    connectorIds?: readonly string[],
    webOverride?: boolean,
  ): boolean => {
    if (command.flowId === BUILTIN_NEW_FLOW_ID) {
      handleNewConversation();
      return true;
    }
    if (command.flowId === BUILTIN_RECAP_FLOW_ID) {
      showRecapNow();
      return true;
    }
    const override = overrideRef.current;
    if (command.flowId === IMAGE_TOOLS_FLOW_ID) {
      void runCommand(command, input, override?.files ?? attachments.map((file) => file.path), override?.from);
      if (!override) clearAttachments();
      return true;
    }
    const directConnector = parseMcpCommandFlowId(command.flowId);
    if (command.flowId === BUILTIN_AGENT_FLOW_ID || directConnector) {
      if (!override && (!(directConnector ? choicesReady : mayAsk()) || !canUpload())) return false;
      const named = connectorIds ?? (directConnector ? [directConnector] : activeConnectorIds);
      const onlyLyrics = named.includes(BUILTIN_LYRICS_SERVER_ID)
        && (directConnector || !knowledgeOnly) && !(override?.files ?? attachments).length
        && ((named.length === 1 ? lyricsCommandInput(input) : naturalLyricsInput(input)) !== null
          || lyricsTranslationIntent(input, useI18nStore.getState().locale) !== null);
      if (!onlyLyrics && askSignIn(activeModelUrl)) return false;
      if (!input.trim()) {
        setExportToast({ message: t('agent.error.empty'), level: 'warning' });
        return false;
      }
      const scope = connectorIds
        ?? (directConnector ? handleDiscloseConnector(directConnector) : activeConnectorIds);
      const attachmentPaths = override?.files ?? attachments.map((a) => a.path).filter(Boolean);
      const onlyKnowledge = knowledgeOnly && !directConnector;
      sendOrInterject(input, attachmentPaths.length > 0, (from) => {
        void runAgentCommand(input, activeModelUrl, attachmentPaths, onlyLyrics ? [BUILTIN_LYRICS_SERVER_ID] : scope, webOverride ?? webForRun(web, webOff), onlyKnowledge, onlyKnowledge ? knowledgeFiles : undefined, undefined, from);
      }, override?.from);
      if (!override && attachmentPaths.length > 0) clearAttachments();
      return true;
    }
    void runCommand(command, input, undefined, override?.from);
    return true;
  }, [
    activeModelUrl, askSignIn, attachments, clearAttachments, choicesReady, mayAsk, activeConnectorIds, handleDiscloseConnector, canUpload,
    handleNewConversation, showRecapNow, runCommand, runAgentCommand, web, webOff, knowledgeOnly, knowledgeFiles, t,
  ]);

  const handleEditPrompt = useCallback(async (edit: PromptEditSubmit): Promise<boolean> => {
    const from = sendOrigin();
    if (!from.path || from.temporary || !mayAsk()) return false;
    if (!parseImageCommand(edit.text) && askSignIn(activeModelUrl)) return false;
    const send = promptAreaRef.current?.sendText(edit.text, edit.attachments.length > 0);
    const result = await heldFor(from, fileApi.rewindConversation({ filePath: from.path, turnIndex: edit.turnIndex, expected: edit.original, text: edit.text })
      .catch((): PromptRewindResult => ({ ok: false, reason: 'failed' })));
    if (!result.ok) {
      setExportToast({ message: t(result.reason === 'conflict' ? 'chat.promptEdit.conflict' : 'chat.promptEdit.failed'), level: 'error' });
      return false;
    }
    showText(from.path, result.content);
    sendApart(from, edit.text, edit.attachments, send);
    return true;
  }, [activeModelUrl, askSignIn, mayAsk, sendApart, t]);

  const handleAnalyzeXPost = useCallback((link: string): void => {
    const flowId = desktopAnalyzeIdFor(link);
    if (flowId) void runCommand(builtinChatCommand(flowId), xAnalyzeInput(link));
  }, [runCommand]);

  const handlePlaceButton = useCallback((line: string): void => {
    if (placeLineOf(line)?.action !== 'photos' && askSignIn(activeModelUrl)) return;
    sendTurn({ prompt: line, targetUrl: activeModelUrl });
  }, [activeModelUrl, askSignIn, sendTurn]);

  const handleAskStock = useCallback((question: string): void => {
    if (mayAsk() && !askSignIn(activeModelUrl)) sendApart(sendOrigin(), question, [], promptAreaRef.current?.sendText(question, false));
  }, [activeModelUrl, askSignIn, mayAsk, sendApart]);

  const handleTurnButton = useCallback((commandLine: string, originals?: string[]): void => {
    if (originals) {
      void runCommand(imageChatCommand(), commandLine, originals);
      return;
    }
    const line = turnCommandLine(commandLine, chatCommands);
    if (line.kind === 'unknown') handleUnknownCommand(line.name);
    if (line.kind === 'run') void runCommand(line.command, line.input);
  }, [chatCommands, runCommand, handleUnknownCommand]);

  const handleRetryFailed = useCallback(async (retry: FailedTurnRetry): Promise<void> => {
    const from = sendOrigin();
    if (!from.path || from.temporary || !mayAsk()) return;
    const route = retryRouteFor(retry, useAgentRunStore.getState().resumable);
    if (retryUsesComposerModel(route) && askSignIn(activeModelUrl)) return;
    if (route.kind === 'resume') {
      void resumeAgentRun(route.run, activeModelUrl, retry.prompt, retry.attachments);
      return;
    }
    const localImage = retry.command === 'image' && parseImageCommand(retry.prompt);
    const line = !localImage && route.kind === 'commandLine' ? turnCommandLine(retry.prompt, chatCommands) : null;
    if (line && line.kind !== 'run') {
      if (line.kind === 'unknown') handleUnknownCommand(line.name);
      else setExportToast({ message: t('chat.failed.retryFailed'), level: 'error' });
      return;
    }
    const command = localImage ? imageChatCommand() : route.kind === 'builtin' ? builtinChatCommand(route.flowId) : line?.command;
    const send = command
      ? (origin: SendOrigin): boolean => {
        void runCommand(command, line?.input ?? retry.prompt, localImage ? retry.attachments : undefined, origin);
        return true;
      }
      : promptAreaRef.current?.sendText(retry.prompt, retry.attachments.length > 0);
    const result = await heldFor(from, fileApi.dropFailedTurn({ filePath: from.path, turnIndex: retry.turnIndex, expected: retry.prompt })
      .catch((): FailedTurnDropResult => ({ ok: false, reason: 'failed' })));
    if (!result.ok) {
      setExportToast({ message: t(result.reason === 'conflict' ? 'chat.failed.conflict' : 'chat.failed.retryFailed'), level: 'error' });
      return;
    }
    if (retry.runId) void discardAgentRun(retry.runId);
    showText(from.path, result.content);
    sendApart(from, retry.prompt, retry.attachments, send);
  }, [activeModelUrl, askSignIn, chatCommands, mayAsk, discardAgentRun, handleUnknownCommand, resumeAgentRun, runCommand, sendApart, t]);

  const handleUnknownModel = useCallback((query: string): void => {
    setExportToast({ message: fillTemplate(t('chat.model.command.notFound'), { query }), level: 'warning' });
  }, [t]);

  const titleEdit = useOpenFileTitle({ selectedFile, fileContent, isDocument: sharingDocument });

  const focusMoreButton = useCallback(() => {
    viewMenuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, []);

  const showConversationView = shouldShowConversationView({
    layoutMode,
    turnCount: conversation?.turns.length ?? 0,
    pendingTurnCount: pendingSelectedTurns,
    hasContent: Boolean(fileContent) && Boolean(conversation),
    hasFailedTurn: conversation?.turns.some(isFailedTurn) ?? false,
    hasChart: conversation?.turns.some((turn) => stockChartsOf(turn.meta).length > 0 || weatherChartsOf(turn.meta).length > 0 || widgetsOf(turn.meta).length > 0) ?? false,
  });
  const knowledgeOpen = openKnowledgeId !== null && !selectedFile && pendingNewTurns === 0;
  const knowledgeName = useKnowledgeStore((s) => (openKnowledgeId ? s.bases.find((kb) => kb.id === openKnowledgeId)?.name : undefined));
  const blankChat = !(showConversationView && conversation)
    && !(fileContent && parsedBlocks)
    && !selectedFile
    && !knowledgeOpen
    && !(tempChatMode && tempChatConversation && tempChatConversation.turns.length > 0)
    && pendingNewTurns === 0
    && !(tempChatMode && tempChatContent && tempChatBlocks);
  const narrowWindow = useNarrowWindow();
  const handheld = useHandheld();
  const composerCentered = blankChat && !narrowWindow;
  const chatPage = useMemo(
    () => ({ onNewConversation: handleNewConversation, blank: blankChat }),
    [handleNewConversation, blankChat],
  );

  const handleCaptureTurnAs = useCallback(
    (format: CaptureFormat, turn: CaptureTurn) => captureExport.captureTurnAs(format, turn, quickExportZip),
    [captureExport, quickExportZip],
  );

  const handleStartRewrite = useCallback((url: string): void => {
    void startRewrite(url);
  }, [startRewrite]);

  const documentConversation = selectedFile && fileContent && conversation?.thread.notion && conversation.provider === 'Notion'
    ? conversation
    : null;
  const [pendingOpenFocus, setPendingOpenFocus] = useState<PendingOpenFocus | null>(null);
  const handleOpenedByClick = useCallback((path: string): void => {
    focusPromptInput();
    setPendingOpenFocus({ path, held: document.activeElement });
  }, [focusPromptInput]);
  const assistantOpen = useDocAssistantStore((s) => s.open);
  useEffect(() => {
    const target = openFocusTarget({
      pending: pendingOpenFocus,
      selectedPath: selectedFile?.path,
      loaded: fileContent !== null,
      isDocument: documentConversation !== null,
      assistantOpen,
      active: document.activeElement,
      body: document.body,
    });
    if (target === 'wait' || !pendingOpenFocus) return;
    setPendingOpenFocus(null);
    if (target === 'chat') focusPromptInput();
    else if (target === 'assistant') useDocAssistantStore.getState().requestFocus();
  }, [pendingOpenFocus, selectedFile?.path, fileContent, documentConversation, assistantOpen, focusPromptInput]);

  useRegionCaptureIntake({
    addStashed,
    composerHidden: documentConversation !== null,
    onNewConversation: handleNewConversation,
    focusComposer: focusPromptInput,
  });

  const activeConversation = documentConversation ?? (showConversationView && conversation
    ? conversation
    : (tempChatMode && (tempChatConversation?.turns.length ?? 0) > 0 ? tempChatConversation : null));

  const hasConversationOnScreen = activeConversation !== null || Boolean(selectedFile);
  useShortcutAction('nav.find', () => {
    if (!hasConversationOnScreen) {
      openSearch();
      return;
    }
    const selected = window.getSelection();
    const text = selected && contentAreaRef.current?.contains(selected.anchorNode) ? selected.toString().trim() : '';
    useConversationFindStore.getState().show(text && text.length <= FIND_PREFILL_MAX && !text.includes('\n') ? text : undefined);
  }, 'chat');
  useEffect(() => {
    if (!hasConversationOnScreen) useConversationFindStore.getState().close();
  }, [hasConversationOnScreen]);

  const verifyChatCommand = useMemo(
    () => chatCommands.find((command) => command.flowId === BUILTIN_AGENT_FLOW_ID) ?? null,
    [chatCommands],
  );
  const handleVerifySelection = useMemo(
    () => (verifyChatCommand
      ? (text: string) => handleRunChatCommand(verifyChatCommand, withQuotedContext([text], t('chat.selection.verifyAsk')), undefined, true)
      : null),
    [verifyChatCommand, handleRunChatCommand, t],
  );
  const handleQuoteSelection = useCallback((text: string): void => {
    promptAreaRef.current?.insertQuote(text);
  }, []);
  const selectedPath = selectedFile?.path ?? null;
  const handleQuoteIntoAssistant = useCallback((text: string): void => {
    if (selectedPath) quoteIntoAssistant(selectedPath, text);
  }, [selectedPath]);

  const openKbCitation = documentConversation ? openKbCitationInProgram : openCitedFile;
  const handleOpenSource = useCallback((url: string): void => {
    if (isKbCitationUrl(url)) openKbCitation(url);
    else void clipboardApi.openExternalUrl(url);
  }, [openKbCitation]);

  return (
    <ChatPageContext.Provider value={chatPage}>
    <OpenKbCitationContext.Provider value={openKbCitation}>
    <FileDragArea>
      <SidebarDrawer selection={selectedFile?.path ?? null}>
        <Sidebar onNewConversation={handleNewConversation} newChatOpen={blankChat && !tempChatMode} onOpenSearch={openSearch} onOpenedByClick={handleOpenedByClick} />
      </SidebarDrawer>

      {documentConversation && selectedFile && fileContent && (
        <DocumentView
          key={selectedFile.path}
          path={selectedFile.path}
          content={fileContent}
          conversation={documentConversation}
          contentAreaRef={documentAreaRef}
          titleEdit={titleEdit}
          onOpenHistory={() => setHistoryDialogOpen(true)}
          captureBusy={captureExport.captureBusy}
          onOpenCaptureDialog={() => captureExport.setCaptureDialogOpen(true)}
          onOpenShareDialog={() => setShareDialogOpen(true)}
          t={t}
        />
      )}
      {}
      <Box display={documentConversation ? 'none' : 'flex'} flex={1} miw={0}>
      {}
      <FileDropZone
        grow
        onFiles={knowledgeOpen && openKnowledgeId ? (files) => importIntoKnowledgeBase(openKnowledgeId, files, t) : addFiles}
        icon={knowledgeOpen ? FilePlus : Paperclip}
        title={knowledgeOpen && knowledgeName ? fillTemplate(t('kb.page.drop.title'), { name: knowledgeName }) : t('attach.drop.title')}
        detail={knowledgeOpen ? t('kb.page.drop.detail') : attachUnsupportedReason ?? attachRestriction ?? t('attach.drop.detail')}
      >
      {}
      <Stack component="main" data-region="main" data-region-focus={knowledgeOpen ? KB_REGION_FOCUS : undefined} gap={0} flex={1} pos="relative" bg="var(--page-bg)" style={{ overflow: 'hidden' }}>
        {knowledgeOpen && openKnowledgeId && <KnowledgeHeader kbId={openKnowledgeId} />}
        {!selectedFile && !knowledgeOpen && (
          <ChatHeaderRow>
            <Box ml="auto">
              <TempChatToggle />
            </Box>
          </ChatHeaderRow>
        )}
        {selectedFile && (
          <FileHeaderBar
            filePath={selectedFile.path}
            fileContent={fileContent}
            conversation={conversation}
            viewMenuRef={viewMenuRef}
            viewMenuOpen={viewMenuOpen}
            onToggleViewMenu={() => setViewMenuOpen((prev) => !prev)}
            onCloseViewMenu={() => setViewMenuOpen(false)}
            t={t}
            onOpenCaptureDialog={() => captureExport.setCaptureDialogOpen(true)}
            onOpenShareDialog={() => setShareDialogOpen(true)}
            captureBusy={captureExport.captureBusy}
            onStartRewrite={handleStartRewrite}
            {...(fileContent && conversation && conversation.turns.length > 0
              ? { onOpenInfo: () => setInfoDialogOpen(true) }
              : {})}
            {...(fileContent ? { onOpenHistory: () => setHistoryDialogOpen(true) } : {})}
            translateMenuLabel={t('chat.translate.conversation.menu')}
            translateMenu={conversation && conversation.turns.length > 0 ? (
              <TranslateConversationMenu
                path={selectedFile.path}
                conversation={conversation}
                onClose={() => setViewMenuOpen(false)}
                t={t}
              />
            ) : undefined}
          />
        )}

        {}
        <CitedFileArea>
        {}
        <Box flex={composerCentered ? 1 : 0} />
        <Box
          ref={contentAreaRef}
          flex={composerCentered ? '0 0 auto' : 1}
          style={{
            overflowY: blankChat && !tempChatMode ? 'visible' : 'auto',
            ...(blankChat && narrowWindow
              ? { display: 'flex', flexDirection: 'column', justifyContent: 'center' }
              : {}),
          }}
        >
          <ConversationFindBar
            containerRef={contentAreaRef}
            resetKey={selectedFile?.path ?? NEW_CONVERSATION_KEY}
            onClosed={focusPromptInput}
            t={t}
          />
          {}
          {documentConversation ? null : knowledgeOpen && openKnowledgeId ? (
            <KnowledgePage key={openKnowledgeId} kbId={openKnowledgeId} />
          ) : showConversationView && conversation ? (
            <ConversationView
              conversation={conversation}
              conversationPath={selectedFile?.path ?? ''}
              onCaptureTurnAs={handleCaptureTurnAs}
              onChooseAnswer={answerAgentQuestion}
              onTurnButton={handleTurnButton}
              onPlaceButton={handlePlaceButton}
              onAskStock={handleAskStock}
              onAnalyzeXPost={handleAnalyzeXPost}
              {...(selectedFile ? { titleEdit } : {})}
              {...(selectedFile && !tempChatMode ? { onEditPrompt: handleEditPrompt, onRetryFailed: handleRetryFailed } : {})}
            />
          ) : fileContent && parsedBlocks ? (
            <MarkdownView content={fileContent} blocks={parsedBlocks} />
          ) : selectedFile ? (
            <ConversationOpening path={selectedFile.path} />
          ) : tempChatMode && tempChatConversation && tempChatConversation.turns.length > 0 ? (
            <ConversationView conversation={tempChatConversation} conversationPath={NEW_CONVERSATION_KEY} onChooseAnswer={answerAgentQuestion} onTurnButton={handleTurnButton} onPlaceButton={handlePlaceButton} onAnalyzeXPost={handleAnalyzeXPost} onAskStock={handleAskStock} />
          ) : pendingNewTurns > 0 ? (
            <ConversationView conversation={EMPTY_CONVERSATION} conversationPath={NEW_CONVERSATION_KEY} />
          ) : tempChatMode && tempChatContent && tempChatBlocks ? (
            <MarkdownView content={tempChatContent} blocks={tempChatBlocks} />
          ) : tempChatMode ? (
            <IncognitoWelcome />
          ) : (
            <WelcomeScreen />
          )}
        </Box>

        {}
        {conversationRecap.icon && (
          <Box pos="relative" h={0} style={{ zIndex: 1 }}>
            <Box pos="absolute" bottom={10} right={24}>
              <RecapButton
                title={t('chat.recap.title')}
                lines={conversationRecap.recap?.lines ?? []}
                emptyText={t('chat.recap.empty')}
                timeLabel={conversationRecap.recap?.at ? formatTime(conversationRecap.recap.at) : ''}
                fresh={conversationRecap.icon.fresh}
                onSeen={conversationRecap.dismiss}
              />
            </Box>
          </Box>
        )}

        <Box {...ABOVE_COMPOSER} pb={translatingConversation ? 'xs' : 0}>
          <ConversationTranslateStrip t={t} />
        </Box>

        {conversationRecap.line && (
          <Box {...ABOVE_COMPOSER} pb="xs">
            <RecapLine
              title={t('chat.recap.title')}
              lines={conversationRecap.line === 'recap' ? conversationRecap.recap?.lines ?? [] : []}
              emptyText={t('chat.recap.empty')}
              timeLabel={conversationRecap.line === 'recap' && conversationRecap.recap?.at
                ? formatTime(conversationRecap.recap.at)
                : ''}
              dismissLabel={t('chat.recap.dismiss')}
              onDismiss={conversationRecap.dismiss}
            />
          </Box>
        )}

        <Box
          component="section"
          aria-label={t('a11y.c.composer')}
          data-region="composer"
          data-region-focus="textarea"
          style={{ flexShrink: 0 }}
        >
        <PromptInputArea
          ref={promptAreaRef}
          t={t}
          activeModelUrl={activeModelUrl}
          onChangeModel={handleAiUrlChange}
          onPickModel={handlePickModel}
          onUnknownModel={handleUnknownModel}
          onSend={handleSendPrompt}
          {...(isWebClient() ? {} : { onRunShell: handleRunShell })}
          attachments={attachments}
          arriving={arriving}
          notice={attachmentNotice}
          onAddFiles={addFiles}
          onAddFromClipboard={addFromClipboard}
          attachUnsupportedReason={attachUnsupportedReason}
          attachAccept={attachAccept}
          onRemoveAttachment={removeAttachment}
          chatCommands={chatCommands}
          onRunCommand={handleRunChatCommand}
          onUnknownCommand={handleUnknownCommand}
          choicesReady={choicesReady}
          {...(listsMissing ? { onNeedLists: needLists } : {})}
          chatMode={chatMode}
          web={web}
          webOff={webOff}
          onToggleWeb={toggleWeb}
          onSetWeb={handleComposerSetWeb}
          knowledgeOnly={knowledgeOnly}
          onSetKnowledgeOnly={setKnowledgeOnly}
          knowledgeFileCount={knowledgeFileCount}
          onWholeKnowledge={wholeKnowledge}
          autoWebSignal={autoWebSignal}
          onChangeMode={handleChangeMode}
          onPickMode={handlePickMode}
          connectors={connectors}
          activeConnectorIds={activeConnectorIds}
          onToggleConnector={handleToggleConnector}
          onDiscloseConnectors={handleDiscloseConnectors}
          onRemoveConnectors={removeConnectors}
          centered={composerCentered}
          onStop={composerStop}
        />
        </Box>
        {}
        <Box flex={composerCentered ? 1.25 : 0} pb={blankChat && narrowWindow && !handheld ? 10 : 0}>
          {blankChat && !handheld && (tempChatMode ? <IncognitoHints /> : <WelcomeHints />)}
        </Box>
        </CitedFileArea>
      </Stack>
      </FileDropZone>
      </Box>

      <SelectionTools
        contentAreaRef={documentConversation ? documentAreaRef : contentAreaRef}
        conversation={activeConversation}
        path={selectedFile?.path ?? NEW_CONVERSATION_KEY}
        canEdit={Boolean(selectedFile) && pendingSelectedTurns === 0}
        notion={Boolean(documentConversation)}
        onQuote={documentConversation ? handleQuoteIntoAssistant : handleQuoteSelection}
        onVerify={documentConversation ? null : handleVerifySelection}
        onOpenSource={handleOpenSource}
        t={t}
      />
      <RewriteCardHost path={selectedFile?.path ?? NEW_CONVERSATION_KEY} t={t} />

      <ConversationSearchOverlay opened={searchOpen} onClose={() => setSearchOpen(false)} />

      <LoginRequiredDialog
        provider={pendingLoginModel?.provider ?? null}
        t={t}
        onCancel={handleLoginCancel}
        onConfirm={handleLoginConfirm}
      />

      <ShareLinkDialog
        open={shareDialogOpen}
        onClose={() => setShareDialogOpen(false)}
        markdown={shareMarkdown}
        turnCount={sharingDocument ? 0 : conversation?.turns.length ?? 0}
        t={t}
      />

      <ConversationInfoDialog
        open={infoDialogOpen && Boolean(selectedFile)}
        onClose={() => setInfoDialogOpen(false)}
        onClosed={focusMoreButton}
        conversation={conversation}
        content={fileContent ?? ''}
        filePath={selectedFile?.path ?? ''}
      />

      <ConversationHistoryDialog
        open={historyDialogOpen && Boolean(selectedFile)}
        onClose={() => setHistoryDialogOpen(false)}
        filePath={selectedFile?.path ?? ''}
        content={fileContent ?? ''}
        conversation={conversation}
      />

      <ConversationExportDialog captureExport={captureExport} fileNameAi={titleEdit.aiSource} t={t} />
    </FileDragArea>
    </OpenKbCitationContext.Provider>
    </ChatPageContext.Provider>
  );
});

