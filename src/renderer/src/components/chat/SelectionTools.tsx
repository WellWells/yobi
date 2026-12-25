import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Copy, Languages, Library, Pencil, Quote, SearchCheck, Sparkles } from 'lucide-react';
import type { ConversationDoc } from '../../../../shared/conversationDoc';
import type { WritingAction } from '../../../../shared/writingTools';
import { parseCitationSources, resolveSelectionCitations } from '../../../../shared/citations';
import { copyToClipboard } from '../../hooks/useCopyFeedback';
import { useChatSelection, type ChatSelectionState } from '../../hooks/useChatSelection';
import { useHandheld } from '../../hooks/useHandheld';
import { usePressOutside } from '../../hooks/usePressOutside';
import { useAnswerEditStore } from '../../store/answerEditStore';
import { useWritingToolsStore } from '../../store/writingToolsStore';
import { splitMarkdownBlocks } from '../../utils/markdownBlocks';
import { selectionLocator } from '../../utils/notionEditorBlocks';
import { useAgentRunStore } from '../../store/useAgentRunStore';
import { snapshotAnswerSelection, type SelectionSnapshot } from '../../utils/selectionSnapshot';
import { SelectionToolbar, type SelectionAction, type SelectionRect } from './SelectionToolbar';
import { WritingToolsPanel } from './WritingToolsPanel';
import { WritingToolsSheet } from './WritingToolsSheet';
import { contextAround, markRewriteSource, startRewrite, subscribeRewriteProgress } from './writingToolsActions';
import { translateBusy, turnKey, useTranslateStore } from '../../store/translateStore';
import { useI18nStore } from '../../store/i18nStore';
import { defaultTargetLanguage, type TranslateLanguage } from '../../../../shared/translateLanguages';
import { LanguageMenuItems } from './translate/LanguageMenuItems';
import { SELECTION_TRANSLATE_HEIGHT, SelectionTranslatePanel } from './translate/SelectionTranslatePanel';
import { takeSelectedText, useSelectionTranslate, type SelectedText } from './translate/useSelectionTranslate';

interface SelectionToolsProps {
  contentAreaRef: React.RefObject<HTMLDivElement | null>;
  conversation: ConversationDoc | null;
  path: string;
  canEdit: boolean;
  notion: boolean;
  onQuote: ((text: string) => void) | null;
  onVerify: ((text: string) => boolean) | null;
  onOpenSource: (url: string) => void;
  t: (key: string) => string;
}

function rectOf(range: Range): SelectionRect | null {
  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;
  return { top: rect.top, bottom: rect.bottom, left: rect.left, width: rect.width };
}

export const SelectionTools: React.FC<SelectionToolsProps> = ({
  contentAreaRef, conversation, path, canEdit, notion, onQuote, onVerify, onOpenSource, t,
}) => {
  const handheld = useHandheld();
  const locate = useMemo(() => selectionLocator(notion, t), [notion, t]);
  const { selection: liveSelection, clear: clearSelection } = useChatSelection(contentAreaRef);
  const [held, setHeld] = useState<{ state: ChatSelectionState; taken: SelectedText } | null>(null);
  const selection = liveSelection ?? held?.state ?? null;
  const locale = useI18nStore((s) => s.locale);
  const recentLanguages = useTranslateStore((s) => s.recent);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [panel, setPanel] = useState<SelectionSnapshot | null>(null);
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const setQuote = useWritingToolsStore((s) => s.setQuote);
  const startEdit = useAnswerEditStore((s) => s.start);
  const awaitingRun = useAgentRunStore((s) => s.pendingQuestion?.runId ?? null);
  const translateJobs = useTranslateStore((s) => s.jobs);
  const translation = useSelectionTranslate();
  const closeTranslation = translation.close;
  const openTranslation = translation.open;

  useEffect(() => subscribeRewriteProgress(), []);
  useEffect(() => {
    setQuote(onQuote);
    return () => setQuote(null);
  }, [onQuote, setQuote]);

  const closePanel = useCallback((keepMark = false): void => {
    setPanel(null);
    if (!keepMark && useWritingToolsStore.getState().job === null) markRewriteSource(null);
  }, []);

  useEffect(() => {
    setSourcesOpen(false);
  }, [selection?.text, selection?.turnIndex]);

  useEffect(() => {
    clearSelection();
    setHeld(null);
    setSourcesOpen(false);
    closePanel();
    closeTranslation();
  }, [path, clearSelection, closePanel, closeTranslation]);

  usePressOutside([toolbarRef], () => closePanel(), panel !== null);
  usePressOutside([toolbarRef], () => closeTranslation(), translation.current !== null);
  const unfolded = panel !== null || translation.current !== null;
  usePressOutside([toolbarRef, contentAreaRef], () => {
    closePanel();
    closeTranslation();
    clearSelection();
    setHeld(null);
    window.getSelection()?.removeAllRanges();
  }, selection !== null || unfolded);
  useEffect(() => {
    if (!unfolded) return undefined;
    const container = contentAreaRef.current;
    const onScroll = (): void => redraw();
    container?.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      container?.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [unfolded, contentAreaRef]);

  const sources = useMemo(() => {
    if (!selection || selection.turnIndex === null || !conversation) return [];
    const response = conversation.turns[selection.turnIndex]?.response ?? '';
    if (!response) return [];
    return resolveSelectionCitations(selection.text, selection.blockText, parseCitationSources(response));
  }, [selection, conversation]);

  const openPanel = useCallback((): void => {
    if (panel) {
      closePanel();
      return;
    }
    const snapshot = snapshotAnswerSelection();
    if (!snapshot) return;
    setPanel(snapshot);
    markRewriteSource(snapshot.range);
  }, [panel, closePanel]);

  const run = useCallback((action: WritingAction, instruction?: string): void => {
    const snapshot = panel;
    const turn = snapshot ? conversation?.turns[snapshot.turnIndex] : undefined;
    if (!snapshot || !turn) return;
    const range = locate(turn.response, snapshot.text, snapshot.hint);
    let insertAt: number | null = null;
    if (!range) {
      const blocks = splitMarkdownBlocks(turn.response).filter((block) => block.kind !== 'definition');
      const { index, count } = snapshot.anchorBlock;
      if (count === blocks.length && index >= 0) insertAt = blocks[index].end;
    }
    closePanel(true);
    clearSelection();
    window.getSelection()?.removeAllRanges();
    void startRewrite({
      action,
      ...(instruction ? { instruction } : {}),
      text: range ? turn.response.slice(range.start, range.end) : snapshot.text.trim(),
      context: range
        ? contextAround(turn.response, range, turn.prompt)
        : { question: turn.prompt, around: turn.response },
      target: {
        kind: 'file',
        path,
        turnIndex: snapshot.turnIndex,
        response: turn.response,
        range,
        insertAt,
      },
      anchor: snapshot.anchor,
    });
  }, [panel, conversation, path, locate, closePanel, clearSelection]);

  const edit = useCallback((): void => {
    const snapshot = panel ?? snapshotAnswerSelection();
    const turn = snapshot ? conversation?.turns[snapshot.turnIndex] : undefined;
    if (!snapshot || !turn) return;
    const range = locate(turn.response, snapshot.text, snapshot.hint);
    startEdit(path, snapshot.turnIndex, turn.response, range?.start);
    closePanel();
    clearSelection();
    window.getSelection()?.removeAllRanges();
  }, [panel, conversation, path, locate, startEdit, closePanel, clearSelection]);

  const translating = translation.current !== null;
  const translateInto = useCallback((to?: TranslateLanguage): void => {
    openTranslation(to, held?.taken);
    setHeld(null);
  }, [openTranslation, held]);
  const languageMenuFor = useCallback((text: string) => ({
    content: (
      <LanguageMenuItems
        defaultTag={defaultTargetLanguage(text, locale, recentLanguages)}
        onPick={(tag) => translateInto(tag)}
        t={t}
      />
    ),
    onOpenChange: (opened: boolean) => {
      const state = liveSelection;
      const taken = opened ? takeSelectedText() : null;      setHeld(opened && state && taken ? { state, taken } : null);
    },
  }), [locale, recentLanguages, translateInto, liveSelection, t]);

  const actions = useMemo<SelectionAction[]>(() => {
    const translate: SelectionAction = {
      id: 'translate',
      label: t('chat.selection.translate'),
      Icon: Languages,
      expands: true,
      active: translating,
      run: translating ? closeTranslation : () => translateInto(),
      ...(translating || !selection ? {} : { hoverMenu: languageMenuFor(selection.text) }),
    };
    if (translating) return [translate];
    if (!selection && !panel) return [];
    const inAnswer = panel !== null || Boolean(selection?.inAnswer);
    const list: SelectionAction[] = [];
    if (inAnswer) {
      list.push({ id: 'rewrite', label: t('chat.selection.rewrite'), Icon: Sparkles, run: openPanel, expands: true, active: panel !== null });
      const turnIndex = panel?.turnIndex ?? selection?.turnIndex ?? null;
      const runId = turnIndex === null ? undefined : conversation?.turns[turnIndex]?.meta.r;
      const awaiting = Boolean(runId) && runId === awaitingRun;
      const busy = turnIndex !== null && translateBusy(translateJobs[turnKey(path, turnIndex)]);
      if (canEdit && !awaiting && !busy) list.push({ id: 'edit', label: t('chat.selection.edit'), Icon: Pencil, run: edit });
    }
    if (panel) return list;
    const text = selection?.text ?? '';
    list.push({
      id: 'copy',
      label: t('chat.selection.copy'),
      Icon: Copy,
      run: () => {
        void copyToClipboard(window.getSelection()?.toString() || text);
        clearSelection();
      },
    });
    if (onQuote) {
      list.push({
        id: 'quote',
        label: t('chat.selection.quote'),
        Icon: Quote,
        run: () => {
          onQuote(text);
          clearSelection();
        },
      });
    }
    list.push(translate);
    if (sources.length > 0) {
      list.push({ id: 'sources', label: t('chat.selection.sources'), Icon: Library, run: () => setSourcesOpen((open) => !open) });
    } else if (onVerify && inAnswer) {
      list.push({
        id: 'verify',
        label: t('chat.selection.verify'),
        Icon: SearchCheck,
        run: () => { if (onVerify(text)) clearSelection(); },
      });
    }
    return list;
  }, [
    selection, panel, canEdit, conversation, awaitingRun, sources, onQuote, onVerify, openPanel, edit, clearSelection, t,
    translating, translateInto, closeTranslation, translateJobs, path, languageMenuFor,
  ]);

  const rect = panel
    ? rectOf(panel.range)
    : translation.current ? rectOf(translation.current.range) : selection?.rect ?? null;
  const sheet = handheld && <WritingToolsSheet opened={panel !== null} onRun={run} onClose={() => closePanel()} t={t} />;
  if (!rect || actions.length === 0) return <>{null}{sheet}</>;

  const unfoldedPanel = panel && !handheld ? <WritingToolsPanel onRun={run} onClose={() => closePanel()} t={t} /> : undefined;
  const translatePanel = translation.current ? (
    <SelectionTranslatePanel
      state={translation.current}
      onRetarget={translation.retarget}
      {...(onQuote ? {
        onQuote: (text: string) => {
          onQuote(text);
          closeTranslation();
        },
      } : {})}
      t={t}
    />
  ) : undefined;

  return (
    <>
      <SelectionToolbar
        ref={toolbarRef}
        rect={rect}
        actions={actions}
        sources={sources}
        sourcesOpen={sourcesOpen}
        sourcesLabel={t('chat.selection.sourcesTitle')}
        onOpenSource={onOpenSource}
        panel={unfoldedPanel ?? translatePanel}
        {...(translatePanel ? { panelHeight: SELECTION_TRANSLATE_HEIGHT } : {})}
        {...(contentAreaRef.current ? { bounds: contentAreaRef.current.getBoundingClientRect() } : {})}
        t={t}
      />
      {sheet}
    </>
  );
};
