import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ActionIcon, Box } from '@mantine/core';
import { Globe, Lightbulb, Plus, SquarePen, Terminal } from 'lucide-react';
import { AppTextarea } from '../AppTextarea';
import { ROUND_FILL } from '../PanelToolbar';
import { LinkedTextNotice } from './LinkedTextNotice';
import { ModelDropdown } from './ModelDropdown';
import { ModeDropdown, modeSummary, type ModeChoices } from './ModeDropdown';
import { ComposerLayout, composerFieldRows } from './ComposerLayout';
import { HANDHELD_ADD_BUTTON_SIZE } from './composerOneRow';
import { ComposerPill } from './ComposerPill';
import { ThinkingPill, useThinkingControl } from './ThinkingPill';
import { thinkingPillLabel } from '../../config/thinkingControl';
import { ComposerSheet, type ComposerSheetPage } from './ComposerSheet';
import { AttachmentChips, type AttachmentChipItem } from './AttachmentChips';
import { ComposerAddButton } from './ComposerAddButton';
import { composerMenuDirection } from './composerMenuDirection';
import { ComposerNotice } from './ComposerNotice';
import { QuoteChips } from './QuoteChips';
import { SlashCommandMenu } from './SlashCommandMenu';
import { ModelCommandMenu } from './ModelCommandMenu';
import {
  builtinChatCommand,
  imageChatCommand,
  filterChatCommands,
  modelMenuQuery,
  parseSlashCommand,
  slashMenuQuery,
  type ChatCommand,
} from '../../hooks/useChatCommands';
import { useModelStops } from '../../hooks/useModelStops';
import { filterModelStops, stopKey, type ModelStop } from '../../config/modelStops';
import {
  chatModeFlowId,
  chatModeForCommandId,
  commandIcon,
  findChatMode,
  type ChatMode,
} from '../../config/chatModes';
import { renderCandidateIcon } from '../../config/connectorIcons';
import { composerNoticeText, pickComposerNotice } from '../../utils/composerNotice';
import { looksLikeFlowRequest } from '../../../../shared/flowIntent';
import { autoEnablesWeb } from '../../../../shared/webIntent';
import { looksLikeToolRequest } from '../../../../shared/toolIntent';
import { parseImageCommand } from '../../../../shared/imageTools';
import { IMAGE_CHAT_FLOW_ID, imageRouteFor, pictureIsWholeJob } from '../../../../shared/imageRequest';
import { useAppStore } from '../../store/appStore';
import { useAgentRunStore } from '../../store/useAgentRunStore';
import { endTarget, homeTarget } from '../../utils/composerKeys';
import { isComposingKey } from '../../utils/imeKeys';
import { withQuotedContext } from '../../utils/composerQuotes';
import { draftWithReturned } from '../../utils/stoppedSends';
import { keepDraft, keptDraft } from '../../utils/keptDraft';
import type { ArrivingAttachment } from '../../hooks/usePromptAttachments';
import { useHandheld } from '../../hooks/useHandheld';
import { useLinkedText } from '../../hooks/useLinkedText';
import { isOriginOpen, sendOrigin, type SendOrigin } from '../../utils/sendOrigin';
import { isSendKey, worksByFinger } from '../../utils/touch';
import { isWebClient } from '../../utils/webClient';
import { collectPastedFiles, pasteMayHoldSystemFile } from '../../utils/pastedFiles';
import { comboLabel } from '../../../../shared/shortcuts';
import { isMac } from '../../utils/keyLabels';
import {
  BUILTIN_AGENT_FLOW_ID,
  BUILTIN_CHAT_FLOW_ID,
  BUILTIN_MODEL_FLOW_ID,
  BUILTIN_RECAP_FLOW_ID,
  type PromptAttachment,
  type ShellInfo,
} from '../../../../shared/types';
import { shellBangCommand } from '../../../../shared/shellBang';
import { attachmentApi, shellApi } from '../../api/electronApi';
import { SHELL_COLOR } from './composerFrame';
import { mcpCommandFlowId, parseMcpCommandFlowId } from '../../../../shared/mcpCommand';
import { lyricsTranslationIntent } from '../../../../shared/lyricsTranslation';
import { BUILTIN_LYRICS_SERVER_ID, connectorTitle } from '../../../../shared/builtinConnectors';
import { useI18nStore } from '../../store/i18nStore';
import { composerConnectors, type KeywordCandidate } from '../../../../shared/connectorKeywords';
import { desktopLinkFlowFor } from '../../../../shared/builtinFlows';
import { currentLinkSiteFilter } from '../../store/linkRecognitionStore';
import { useResolvedCombo } from '../../store/shortcutStore';
import { useComposerRewrite } from './composerRewrite';
import { deleteAllText, wantsComposerClear } from './composerClear';
import { replaceAllText, useExternalEditor, wantsExternalEditor } from './composerExternalEditor';
import { insertPathsAtCaret, wantsPathPaste } from './composerPastePath';
import { showAppNotice } from '../../hooks/useUiNotifications';
import { fillTemplate } from '../../../../shared/fillTemplate';

interface PromptInputAreaProps {
  t: (key: string) => string;
  activeModelUrl: string;
  onChangeModel: (url: string) => void;
  onPickModel: (stop: ModelStop) => void;
  onUnknownModel: (query: string) => void;
  onSend: (text: string) => boolean;
  onRunShell?: (command: string) => boolean;
  attachments: PromptAttachment[];
  arriving?: readonly ArrivingAttachment[];
  notice: string | null;
  onAddFiles: (files: File[]) => void;
  onAddFromClipboard: () => void;
  attachUnsupportedReason: string | null;
  attachAccept: string;
  onRemoveAttachment: (id: string) => void;
  chatCommands: ChatCommand[];
  onRunCommand: (
    command: ChatCommand,
    input: string,
    connectorIds?: readonly string[],
    web?: boolean,
  ) => boolean;
  onUnknownCommand: (command: string) => void;
  choicesReady?: boolean;
  onNeedLists?: () => Promise<boolean>;
  chatMode: ChatMode;
  onChangeMode: (mode: ChatMode) => void;
  onPickMode?: (mode: ChatMode) => void;
  web: boolean;
  webOff: boolean;
  onToggleWeb: () => void;
  onSetWeb: (on: boolean) => void;
  knowledgeOnly?: boolean;
  onSetKnowledgeOnly?: (on: boolean) => void;
  knowledgeFileCount?: number;
  onWholeKnowledge?: () => void;
  autoWebSignal?: number;
  connectors: KeywordCandidate[];
  activeConnectorIds: readonly string[];
  onToggleConnector: (id: string) => void;
  onDiscloseConnectors: (ids: readonly string[]) => readonly string[];
  onRemoveConnectors: (ids: readonly string[]) => void;
  centered?: boolean;
  onStop?: () => void;
}

export interface PromptInputAreaHandle {
  focusPrompt: () => void;
  insertQuote: (text: string) => void;
  sendText: (text: string, hasAttachments: boolean) => (from?: SendOrigin) => boolean;
  restoreDraft: (text: string) => void;
}

interface SendSource {
  withQuotes: (text: string) => string;
  quoteCount: number;
  hasAttachments: boolean;
  fromDraft: boolean;
  clearText: () => void;
  clearAll: () => void;
  asMessage?: boolean;
  from?: SendOrigin;
}

const NOOP = (): void => {};
const NOTHING_ARRIVING: readonly ArrivingAttachment[] = [];

export const PromptInputArea = React.memo(React.forwardRef<PromptInputAreaHandle, PromptInputAreaProps>(({
  t,
  activeModelUrl,
  onChangeModel,
  onPickModel,
  onUnknownModel,
  onSend,
  onRunShell,
  attachments,
  arriving = NOTHING_ARRIVING,
  notice,
  onAddFiles,
  onAddFromClipboard,
  attachUnsupportedReason,
  attachAccept,
  onRemoveAttachment,
  chatCommands,
  onRunCommand,
  onUnknownCommand,
  choicesReady = true,
  onNeedLists,
  chatMode,
  onChangeMode,
  onPickMode,
  web,
  webOff,
  onToggleWeb,
  onSetWeb,
  knowledgeOnly = false,
  onSetKnowledgeOnly,
  knowledgeFileCount = 0,
  onWholeKnowledge,
  autoWebSignal = 0,
  connectors,
  activeConnectorIds,
  onToggleConnector,
  onDiscloseConnectors,
  onRemoveConnectors,
  centered = false,
  onStop,
}, ref) => {
  const [promptInput, setPromptInput] = useState(keptDraft);
  useEffect(() => { keepDraft(promptInput); }, [promptInput]);
  const linked = useLinkedText(promptInput);
  const [quotes, setQuotes] = useState<string[]>([]);
  const handheld = useHandheld();
  const [sheet, setSheet] = useState<ComposerSheetPage | null>(null);
  useEffect(() => { if (!handheld) setSheet(null); }, [handheld]);
  const tempChatMode = useAppStore((s) => s.tempChatMode);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [autoAttached, setAutoAttached] = useState<{ ids: readonly string[]; from: ChatMode }>(
    { ids: [], from: 'chat' },
  );
  const [autoFlow, setAutoFlow] = useState<{ active: boolean; from: ChatMode }>(
    { active: false, from: 'chat' },
  );
  const [autoWeb, setAutoWeb] = useState(false);
  useEffect(() => {
    if (autoWebSignal > 0) setAutoWeb(true);
  }, [autoWebSignal]);
  const [menuDismissed, setMenuDismissed] = useState(false);
  const cycleModelKeys = comboLabel(useResolvedCombo('chat.cycleModel'), isMac);
  const modelTooltip = cycleModelKeys
    ? fillTemplate(t('chat.model.tooltip'), { shortcut: cycleModelKeys })
    : fillTemplate(t('chat.model.tooltip').replace(' · {{shortcut}}', ''), { shortcut: '' });
  const promptInputRef = useRef<HTMLTextAreaElement>(null);
  const readyToType = useCallback((): void => {
    if (!worksByFinger()) promptInputRef.current?.focus();
  }, []);

  const externalEditor = useExternalEditor({
    onText: (text, closed) => {
      const field = promptInputRef.current;
      if (text !== null) {
        if (!field || !replaceAllText(field, text)) setPromptInput(text);
        setMenuDismissed(false);
      }
      if (closed && field) {
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
      }
    },
    onFailed: () => showAppNotice({ title: t('chat.editor.failed'), level: 'error' }),
  });
  const { finish: finishEditor, open: openEditor } = externalEditor;

  useImperativeHandle(ref, () => ({
    focusPrompt: () => readyToType(),
    insertQuote: (text: string) => {
      const quote = text.trim();
      if (quote) setQuotes((current) => [...current, quote]);
      promptInputRef.current?.focus();
    },
    sendText: (text: string, hasAttachments: boolean) => {
      const route = routeSendRef.current;
      return (from) => {
        const trimmed = text.trim();
        let sent = false;
        if (trimmed) {
          route(trimmed, {
            withQuotes: (value) => value,
            quoteCount: 0,
            hasAttachments,
            fromDraft: false,
            clearText: NOOP,
            clearAll: () => { sent = true; },
            asMessage: true,
            ...(from ? { from } : {}),
          });
        }
        return sent;
      };
    },
    restoreDraft: (text: string) => {
      setPromptInput((current) => draftWithReturned(current, text));
      promptInputRef.current?.focus();
    },
  }), []);

  const slashQuery = slashMenuQuery(promptInput);
  const filteredCommands = useMemo(
    () => (slashQuery === null ? [] : filterChatCommands(chatCommands, slashQuery)),
    [slashQuery, chatCommands],
  );
  const menuOpen = slashQuery !== null && !menuDismissed
    && (filteredCommands.length > 0 || slashQuery === '');

  const { stops: modelStops, currentKey: currentModelKey } = useModelStops(activeModelUrl);
  const hasModelCommand = chatCommands.some((c) => c.flowId === BUILTIN_MODEL_FLOW_ID);
  const modelQuery = hasModelCommand ? modelMenuQuery(promptInput) : null;
  const filteredStops = useMemo(
    () => (modelQuery === null ? [] : filterModelStops(modelStops, modelQuery)),
    [modelQuery, modelStops],
  );
  const modelMenuOpen = modelQuery !== null && !menuDismissed;
  const listLength = modelMenuOpen ? filteredStops.length : menuOpen ? filteredCommands.length : 0;
  const menuDirection = composerMenuDirection(centered);

  useEffect(() => { setHighlightedIndex(0); }, [slashQuery]);
  useEffect(() => {
    if (modelQuery === null) return;
    const current = modelQuery.trim() === ''
      ? filteredStops.findIndex((stop) => stopKey(stop) === currentModelKey)
      : -1;
    setHighlightedIndex(Math.max(current, 0));
  }, [modelQuery, filteredStops, currentModelKey]);

  const handleChangeMode = useCallback((mode: ChatMode) => {
    onChangeMode(mode);
    readyToType();
  }, [onChangeMode]);
  const pickMode = useCallback((mode: ChatMode) => {
    (onPickMode ?? onChangeMode)(mode);
    readyToType();
  }, [onPickMode, onChangeMode]);

  const selectCommand = useCallback((command: ChatCommand, mayRun = true) => {
    if (command.action && mayRun) {
      setPromptInput('');
      setMenuDismissed(false);
      onRunCommand(command, '');
      readyToType();
      return;
    }
    const mode = chatModeForCommandId(command.flowId);
    if (mode) {
      setPromptInput('');
      setMenuDismissed(false);
      pickMode(mode);
      return;
    }
    if (parseMcpCommandFlowId(command.flowId)) {
      setPromptInput('');
      setMenuDismissed(false);
      onDiscloseConnectors([parseMcpCommandFlowId(command.flowId) as string]);
      readyToType();
      return;
    }
    setPromptInput(`/${command.command} `);
    setMenuDismissed(false);
    readyToType();
  }, [onRunCommand, pickMode, onDiscloseConnectors]);

  const pickModel = useCallback((stop: ModelStop) => {
    setPromptInput('');
    setMenuDismissed(false);
    onPickModel(stop);
    readyToType();
  }, [onPickModel]);

  const activeConnectorFlowIds = useMemo(
    () => new Set(activeConnectorIds.map(mcpCommandFlowId)),
    [activeConnectorIds],
  );

  const modeFlowId = chatModeFlowId(chatMode);
  const modeCommand = useMemo(
    () => (modeFlowId ? chatCommands.find((c) => c.flowId === modeFlowId) ?? null : null),
    [modeFlowId, chatCommands],
  );

  const modeOption = findChatMode(chatMode);
  const placeholder = modeOption.placeholderKey
    ? t(modeOption.placeholderKey)
    : t(tempChatMode ? 'chat.tempMode.input.placeholder' : 'input.placeholder.short');
  const modeNotice = modeCommand && !modeOption.takesAttachments && attachments.length > 0
    ? t('chat.mode.attachments.ignored')
    : null;

  const autoAttachedConnectors = useMemo(
    () => connectors
      .filter((c) => autoAttached.ids.includes(c.id) && activeConnectorIds.includes(c.id)),
    [connectors, autoAttached, activeConnectorIds],
  );
  const selectedPath = useAppStore((s) => s.selectedFile?.path ?? '');
  const noticePath = useRef('');
  useEffect(() => {
    const previous = noticePath.current;
    noticePath.current = selectedPath;
    if (previous && selectedPath && previous !== selectedPath) {
      setAutoAttached({ ids: [], from: 'chat' });
      setAutoWeb(false);
    }
  }, [selectedPath]);

  const undoAutoFlow = useCallback((): void => {
    if (autoFlow.from !== 'agent') handleChangeMode(autoFlow.from);
    setAutoFlow({ active: false, from: 'chat' });
  }, [autoFlow, handleChangeMode]);

  const undoAutoWeb = useCallback((): void => {
    onSetWeb(false);
    setAutoWeb(false);
  }, [onSetWeb]);

  const undoAutoAttach = useCallback((): void => {
    onRemoveConnectors(autoAttached.ids);
    if (autoWeb) undoAutoWeb();
    if (autoAttached.from !== 'agent') handleChangeMode(autoAttached.from);
    setAutoAttached({ ids: [], from: 'chat' });
  }, [autoAttached, autoWeb, undoAutoWeb, onRemoveConnectors, handleChangeMode]);

  const shellDraft = onRunShell !== undefined && shellBangCommand(promptInput) !== null;
  const [shellInfo, setShellInfo] = useState<ShellInfo | null>(null);
  useEffect(() => {
    if (!shellDraft) {
      setShellInfo(null);
      return;
    }
    let current = true;
    void shellApi.info(selectedPath || undefined)
      .then((info) => { if (current) setShellInfo(info); })
      .catch(() => undefined);
    return () => { current = false; };
  }, [shellDraft, selectedPath]);

  const composerNotice = pickComposerNotice({
    shell: shellDraft && shellInfo
      ? fillTemplate(t('chat.shell.notice'), { shell: shellInfo.shell, folder: shellInfo.folder })
      : null,
    autoAttachedNames: autoAttachedConnectors.map((c) => connectorTitle(c, t)),
    autoFlowActive: autoFlow.active,
    autoWebActive: autoWeb && web,
    webLabel: t('chat.capability.web.label'),
    plain: notice ?? modeNotice,
    editorOpen: externalEditor.editing,
  });
  const AgentGlyph = commandIcon(BUILTIN_AGENT_FLOW_ID);
  const noticeIcon = composerNotice?.kind === 'connectors'
    ? renderCandidateIcon(autoAttachedConnectors.length === 1 ? autoAttachedConnectors[0] : undefined, 15)
    : composerNotice?.kind === 'flow'
      ? <AgentGlyph size={15} />
      : composerNotice?.kind === 'web' ? <Globe size={15} />
        : composerNotice?.kind === 'editor' ? <SquarePen size={15} />
          : composerNotice?.kind === 'shell' ? <Terminal size={15} color={SHELL_COLOR} /> : null;
  const finishExternalEdit = useCallback((): void => { void finishEditor(true); }, [finishEditor]);
  const noticeAction = composerNotice?.kind === 'editor'
    ? finishExternalEdit
    : composerNotice?.kind === 'connectors'
    ? undoAutoAttach
    : composerNotice?.kind === 'flow'
      ? undoAutoFlow
      : composerNotice?.kind === 'web' ? undoAutoWeb : null;

  const withQuotes = useCallback(
    (text: string): string => withQuotedContext(quotes, text),
    [quotes],
  );
  const clearComposer = useCallback((): void => {
    setPromptInput('');
    setQuotes([]);
    void finishEditor(false);
  }, [finishEditor]);

  const routeSend = useCallback((text: string, source: SendSource): void => {
    const { withQuotes, clearText, from = sendOrigin() } = source;
    const clearComposer = source.clearAll;
    const here = isOriginOpen(from);
    const keepFocus = (): void => {
      if (!here) return;
      if (worksByFinger()) promptInputRef.current?.blur();
      else promptInputRef.current?.focus();
    };
    const shellCommand = onRunShell && !source.asMessage ? shellBangCommand(text) : null;
    if (onRunShell && shellCommand !== null) {
      if (shellCommand && onRunShell(shellCommand)) clearText();
      keepFocus();
      return;
    }
    if (parseImageCommand(text)) {
      if (onRunCommand(imageChatCommand(), text)) clearComposer();
      keepFocus();
      return;
    }
    const parsed = source.asMessage ? null : parseSlashCommand(text);
    const modelCommand = parsed
      ? chatCommands.find((c) => c.flowId === BUILTIN_MODEL_FLOW_ID && c.command === parsed.command)
      : undefined;
    if (parsed && modelCommand) {
      if (!parsed.args) {
        if (source.fromDraft) {
          setPromptInput(`/${modelCommand.command} `);
          setMenuDismissed(false);
        }
        keepFocus();
        return;
      }
      const stop = filterModelStops(modelStops, parsed.args)[0];
      if (stop) pickModel(stop);
      else onUnknownModel(parsed.args);
      keepFocus();
      return;
    }
    const recapCommand = parsed
      ? chatCommands.find((c) => c.flowId === BUILTIN_RECAP_FLOW_ID
        && (c.command === parsed.command || (c.aliases ?? []).includes(parsed.command)))
      : undefined;
    if (recapCommand) {
      onRunCommand(recapCommand, '');
      clearComposer();
      keepFocus();
      return;
    }
    if (here) {
      setAutoAttached({ ids: [], from: chatMode });
      setAutoFlow({ active: false, from: chatMode });
      setAutoWeb(false);
    }
    const enableWeb = (): void => {
      if (!here) return;
      onSetWeb(true);
      setAutoWeb(true);
    };
    const webForAgentRun = (input: string): true | undefined => {
      if (!autoEnablesWeb(input, { web, webOff })) return undefined;
      enableWeb();
      return true;
    };
    if (parsed) {
      if (!parsed.command) return;
      const match = chatCommands.find((c) =>
        c.command === parsed.command || (c.aliases ?? []).includes(parsed.command));
      if (!match) {
        onUnknownCommand(parsed.command);
        return;
      }
      const mode = chatModeForCommandId(match.flowId);
      if (mode && !parsed.args) {
        if (source.fromDraft) setPromptInput('');
        pickMode(mode);
        return;
      }
      const connectorId = parseMcpCommandFlowId(match.flowId);
      if (connectorId) {
        const disclosed = onDiscloseConnectors([connectorId]);
        if (!parsed.args) {
          if (source.fromDraft) setPromptInput('');
          keepFocus();
          return;
        }
        const runAs = chatCommands.find((c) => c.flowId === BUILTIN_AGENT_FLOW_ID) ?? match;
        if (onRunCommand(runAs, withQuotes(parsed.args), disclosed, webForAgentRun(parsed.args))) clearComposer();
        keepFocus();
        return;
      }
      if (match.flowId === BUILTIN_CHAT_FLOW_ID) {
        if (onSend(withQuotes(parsed.args))) clearComposer();
        keepFocus();
        return;
      }
      if (match.flowId === BUILTIN_AGENT_FLOW_ID) {
        if (onRunCommand(match, withQuotes(parsed.args), undefined, webForAgentRun(parsed.args))) clearComposer();
        keepFocus();
        return;
      }
      if (onRunCommand(match, withQuotes(parsed.args))) clearComposer();
      keepFocus();
      return;
    }
    const answering = useAgentRunStore.getState().pendingQuestion?.conversationPath === from.path;
    const plainMessage = source.quoteCount === 0 && !source.hasAttachments && !answering;
    const linkFlow = plainMessage
      ? desktopLinkFlowFor(text, currentLinkSiteFilter())
      : null;
    if (linkFlow) {
      if (onRunCommand(builtinChatCommand(linkFlow), text)) clearComposer();
      keepFocus();
      return;
    }
    const { named, attached, forThisMessage } = composerConnectors(text, connectors, activeConnectorIds, webOff);
    const messageScope = forThisMessage.length > 0 ? [...activeConnectorIds, ...forThisMessage] : undefined;
    const agentCommand = chatCommands.find((c) => c.flowId === BUILTIN_AGENT_FLOW_ID);
    const lookup = lyricsTranslationIntent(text, useI18nStore.getState().locale);
    if (lookup && agentCommand && !source.hasAttachments && !answering && !knowledgeOnly) {
      const app = useAppStore.getState();
      const doc = !here ? null : app.tempChatMode ? app.tempChatConversation : app.conversation;
      if (lookup.lookup || lookup.refersToLyrics || doc?.turns.at(-1)?.meta.lyrics || (source.quoteCount && doc?.turns.some((turn) => turn.meta.lyrics))) {
        if (onRunCommand(agentCommand, withQuotes(text), [BUILTIN_LYRICS_SERVER_ID])) clearComposer();
        keepFocus();
        return;
      }
    }
    const wantsWeb = agentCommand !== undefined && autoEnablesWeb(text, { web, webOff });
    if (
      plainMessage
      && pictureIsWholeJob(text, named.length > 0)
      && imageRouteFor(text, activeModelUrl, { agent: Boolean(modeCommand), temporary: tempChatMode })
    ) {
      if (onRunCommand(builtinChatCommand(IMAGE_CHAT_FLOW_ID), text)) clearComposer();
      keepFocus();
      return;
    }
    if (attached.length > 0 && agentCommand) {
      const disclosed = here ? onDiscloseConnectors(attached) : [...activeConnectorIds, ...attached];
      if (here) setAutoAttached({ ids: attached, from: chatMode });
      if (wantsWeb) enableWeb();
      if (onRunCommand(agentCommand, withQuotes(text), [...disclosed, ...forThisMessage], wantsWeb ? true : undefined)) clearComposer();
      keepFocus();
      return;
    }
    if (!modeCommand && agentCommand && looksLikeFlowRequest(text)) {
      if (here) {
        handleChangeMode('agent');
        setAutoFlow({ active: true, from: chatMode });
      }
      if (onRunCommand(agentCommand, withQuotes(text))) clearComposer();
      keepFocus();
      return;
    }
    if (wantsWeb && agentCommand) {
      enableWeb();
      if (onRunCommand(agentCommand, withQuotes(text), messageScope, true)) clearComposer();
      keepFocus();
      return;
    }
    if (!modeCommand && agentCommand && (messageScope || looksLikeToolRequest(text))) {
      if (onRunCommand(agentCommand, withQuotes(text), messageScope)) clearComposer();
      keepFocus();
      return;
    }
    if (modeCommand) {
      if (onRunCommand(modeCommand, withQuotes(text), messageScope)) clearComposer();
      keepFocus();
      return;
    }
    if (onSend(withQuotes(text))) clearComposer();
    keepFocus();
  }, [
    chatCommands, chatMode, connectors, activeConnectorIds, knowledgeOnly, web, webOff,
    activeModelUrl, tempChatMode,
    modeCommand, handleChangeMode, pickMode, onDiscloseConnectors, onRunCommand, onUnknownCommand,
    onSetWeb, onSend, modelStops, pickModel, onUnknownModel, onRunShell,
  ]);

  const conversationUnreadable = useAppStore((s) => s.contentFailed);
  const canSend = promptInput.trim() !== '' && arriving.length === 0 && (choicesReady || !conversationUnreadable);
  const chips = useMemo((): AttachmentChipItem[] => [
    ...attachments,
    ...(isWebClient() ? arriving.map((file) => ({ ...file, arriving: true })) : []),
  ], [attachments, arriving]);

  const pageId = useAppStore((s) => s.pageId);
  const [sendWaitsIn, setSendWaitsIn] = useState<number | null>(null);
  useEffect(() => { setSendWaitsIn(null); }, [promptInput, pageId, conversationUnreadable]);

  const handleSendPrompt = useCallback(() => {
    const text = promptInput.trim();
    if (!text || arriving.length > 0) return;
    if (!choicesReady) {
      if (!conversationUnreadable) setSendWaitsIn(pageId);
      return;
    }
    routeSend(text, {
      withQuotes,
      quoteCount: quotes.length,
      hasAttachments: attachments.length > 0,
      fromDraft: true,
      clearText: () => {
        setPromptInput('');
        void finishEditor(false);
      },
      clearAll: clearComposer,
    });
  }, [promptInput, arriving.length, quotes.length, attachments.length, withQuotes, clearComposer, finishEditor, routeSend, choicesReady, conversationUnreadable, pageId]);
  useEffect(() => {
    if (sendWaitsIn === null || !choicesReady) return;
    setSendWaitsIn(null);
    if (sendWaitsIn === pageId) handleSendPrompt();
  }, [sendWaitsIn, pageId, choicesReady, handleSendPrompt]);
  useEffect(() => {
    if (sendWaitsIn === null || !onNeedLists) return;
    let over = false;
    void onNeedLists().then((here) => { if (!here && !over) setSendWaitsIn(null); });
    return () => { over = true; };
  }, [sendWaitsIn, onNeedLists]);

  const routeSendRef = useRef(routeSend);
  routeSendRef.current = routeSend;

  const handlePaste = useCallback((event: React.ClipboardEvent<HTMLElement>) => {
    const files = collectPastedFiles(event.clipboardData);
    if (files.length > 0) {
      event.preventDefault();
      onAddFiles(files);
      return;
    }
    if (pasteMayHoldSystemFile(event.clipboardData)) {
      event.preventDefault();
      onAddFromClipboard();
    }
  }, [onAddFiles, onAddFromClipboard]);

  const pasteCopiedPaths = useCallback(async () => {
    const paths = await attachmentApi.pastePaths().catch((): string[] => []);
    const field = promptInputRef.current;
    if (paths.length === 0 || !field) return;
    const refused = insertPathsAtCaret(field, paths);
    if (refused === null) return;
    setPromptInput(refused);
    setMenuDismissed(false);
  }, []);

  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isComposingKey(event.nativeEvent)) return;
    const field = promptInputRef.current;
    const caret = field && field.selectionStart === field.selectionEnd ? field.selectionStart : null;

    if ((event.key === 'Home' || event.key === 'End')
      && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey
      && caret !== null && field) {
      const target = event.key === 'Home' ? homeTarget(promptInput, caret) : endTarget(promptInput, caret);
      if (target !== null) {
        event.preventDefault();
        field.setSelectionRange(target, target);
        return;
      }
    }

    if (!isWebClient() && wantsPathPaste(event)) {
      event.preventDefault();
      void pasteCopiedPaths();
      return;
    }

    if (!isWebClient() && wantsExternalEditor(event)) {
      event.preventDefault();
      void openEditor(promptInput);
      return;
    }

    if (field && wantsComposerClear(event, field, Boolean(promptInput) || quotes.length > 0)) {
      event.preventDefault();
      if (!deleteAllText(field)) setPromptInput('');
      setQuotes([]);
      setMenuDismissed(false);
      return;
    }

    if ((menuOpen || modelMenuOpen) && event.key === 'Escape') {
      event.preventDefault();
      setMenuDismissed(true);
      return;
    }
    if (listLength > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setHighlightedIndex((i) => (i + 1) % listLength);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setHighlightedIndex((i) => (i - 1 + listLength) % listLength);
        return;
      }
      if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
        event.preventDefault();
        if (isSendKey(event) && parseImageCommand(promptInput)) handleSendPrompt();
        else if (modelMenuOpen) pickModel(filteredStops[highlightedIndex] ?? filteredStops[0]);
        else selectCommand(filteredCommands[highlightedIndex] ?? filteredCommands[0], event.key === 'Tab' || isSendKey(event));
        return;
      }
    }
    if (isSendKey(event)) {
      event.preventDefault();
      handleSendPrompt();
    }
  }, [
    promptInput, quotes.length, menuOpen, modelMenuOpen, listLength, filteredCommands, filteredStops,
    highlightedIndex, selectCommand, pickModel, handleSendPrompt, openEditor, pasteCopiedPaths,
  ]);

  const modeChoices: ModeChoices = {
    value: chatMode,
    onChangeMode: onPickMode ?? onChangeMode,
    web,
    onToggleWeb,
    connectors,
    activeConnectorIds,
    onToggleConnector,
    knowledgeOnly,
    ...(onSetKnowledgeOnly ? { onSetKnowledgeOnly } : {}),
    knowledgeFileCount,
    ...(onWholeKnowledge ? { onWholeKnowledge } : {}),
  };
  const { icon: ModeIcon, label: modeLabel } = modeSummary(modeChoices, t);
  const modeOn = chatMode === 'agent' || knowledgeOnly;
  const thinking = useThinkingControl(activeModelUrl);
  const thinkingOn = thinking.kind === 'toggle' ? thinking.on : thinking.kind === 'menu' && thinking.active;
  const rewrite = useComposerRewrite({ draft: promptInput, field: promptInputRef, shell: shellDraft, t });

  const field = (
    <AppTextarea
      ref={promptInputRef}
      tone="prompt"
      aria-label={t('a11y.f.prompt')}
      value={promptInput}
      onChange={(event) => { setPromptInput(event.target.value); setMenuDismissed(false); }}
      onKeyDown={handleKeyDown}
      placeholder={placeholder}
      {...composerFieldRows(handheld)}
      data-shortcut-area="composer"
    />
  );
  const suggestions = (
    <>
      {menuOpen && (
        <SlashCommandMenu
          commands={filteredCommands}
          highlightedIndex={highlightedIndex}
          onSelect={selectCommand}
          onHover={setHighlightedIndex}
          emptyLabel={t('chat.slash.empty')}
          activeFlowIds={activeConnectorFlowIds}
          direction={menuDirection}
        />
      )}
      {modelMenuOpen && (
        <ModelCommandMenu
          stops={filteredStops}
          currentKey={currentModelKey}
          highlightedIndex={highlightedIndex}
          onSelect={pickModel}
          onHover={setHighlightedIndex}
          emptyLabel={t('chat.model.command.empty')}
          direction={menuDirection}
        />
      )}
    </>
  );
  const above = (
    <>
      {linked && <LinkedTextNotice />}

      {composerNotice && (
        <ComposerNotice
          icon={noticeIcon}
          message={composerNoticeText(composerNotice, t)}
          actionLabel={composerNotice.actionKey ? t(composerNotice.actionKey) : null}
          onAction={noticeAction}
        />
      )}

      {chips.length > 0 && (
        <Box p="10px 12px 0" mah="min(12rem, calc(var(--app-height, 100dvh) * 0.25))" style={{ overflowY: 'auto', flexShrink: 0 }}>
          <AttachmentChips
            attachments={chips}
            onRemove={onRemoveAttachment}
            removeLabel={t('attach.remove')}
          />
        </Box>
      )}

      {quotes.length > 0 && (
        <Box p="10px 12px 0">
          <QuoteChips
            quotes={quotes}
            onRemove={(index) => setQuotes((current) => current.filter((_, i) => i !== index))}
            removeLabel={t('chat.selection.quoteRemove')}
          />
        </Box>
      )}

    </>
  );

  return (
    <ComposerLayout
      temporary={tempChatMode}
      shell={shellDraft}
      field={field}
      onFocusField={() => promptInputRef.current?.focus()}
      onPaste={handlePaste}
      suggestions={suggestions}
      above={above}
      start={handheld ? (
        <ActionIcon variant="default" size={HANDHELD_ADD_BUTTON_SIZE} radius="xl" {...ROUND_FILL} c="var(--mantine-color-text)" aria-label={t('composer.sheet.open')} aria-haspopup="dialog" onClick={() => setSheet('all')}>
          <Plus size={20} />
        </ActionIcon>
      ) : (
        <ComposerAddButton
          t={t}
          onAddFiles={onAddFiles}
          disabledReason={attachUnsupportedReason}
          accept={attachAccept}
        />
      )}
      options={<ModeDropdown {...modeChoices} t={t} menuDirection={menuDirection} />}
      model={handheld ? (
        <>
          <ModelDropdown chip menuDirection={menuDirection} value={activeModelUrl} onChange={onChangeModel} />
          {}
          {thinkingOn && (
            <ComposerPill
              label={<Lightbulb size={16} />}
              ariaLabel={thinkingPillLabel(thinking, t)}
              chevron={false}
              tone="chip"
              open={false}
              onClick={() => setSheet(thinking.kind === 'menu' ? 'thinking' : 'all')}
            />
          )}
          {modeOn && (
            <ComposerPill label={<ModeIcon size={16} />} ariaLabel={modeLabel} chevron={false} tone="chip" open={false} onClick={() => setSheet('all')} />
          )}
        </>
      ) : (
        <>
          <ModelDropdown
            value={activeModelUrl}
            onChange={onChangeModel}
            tooltipLabel={modelTooltip}
            menuDirection={menuDirection}
          />
          <ThinkingPill url={activeModelUrl} menuDirection={menuDirection} />
        </>
      )}
      beside={(
        <>
          {handheld && (
            <ComposerSheet
              page={sheet}
              onPage={setSheet}
              mode={modeChoices}
              onRemoveConnectors={onRemoveConnectors}
              activeModelUrl={activeModelUrl}
              onAddFiles={onAddFiles}
              attachBlocked={attachUnsupportedReason}
              attachAccept={attachAccept}
              onRewrite={rewrite.openWhole}
              t={t}
            />
          )}
          {rewrite.dialog}
        </>
      )}
      canSend={canSend}
      onSend={handleSendPrompt}
      onStop={onStop}
    />
  );
}));

PromptInputArea.displayName = 'PromptInputArea';

