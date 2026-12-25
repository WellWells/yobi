import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Flex, Group, Loader, Stack, Text } from '@mantine/core';
import { FilePlus, FolderOpen, Library, Plus } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { knowledgeApi } from '../../api/electronApi';
import { AtComputer } from '../../components/AtComputer';
import { ChatHeaderRow } from '../../components/chat/ChatHeaderRow';
import type { MenuAnchor } from '../../components/ContextMenuPortal';
import { ToolbarIconButton } from '../../components/PanelToolbar';
import { WebDialog } from '../../components/WebDialog';
import { useBackCloses } from '../../hooks/useBackCloses';
import { useElementWidth } from '../../hooks/useElementWidth';
import { useHandheld } from '../../hooks/useHandheld';
import { showAppNotice } from '../../hooks/useUiNotifications';
import { useAppStore } from '../../store/appStore';
import { useI18nStore } from '../../store/i18nStore';
import { useKnowledgeStore } from '../../store/useKnowledgeStore';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { KnowledgeContentSearch } from './KnowledgeContentSearch';
import { KnowledgeFileDetailPanel } from './KnowledgeFileDetail';
import { KnowledgeFileList } from './KnowledgeFileList';
import { underPanel } from './KnowledgeFilePanel';
import { KnowledgeFileSheet } from './KnowledgeFileSheet';
import { KnowledgeFileTable } from './KnowledgeFileTable';
import { KnowledgeListBar, KnowledgePickedBar } from './KnowledgeListBar';
import { KnowledgeFileMenu } from './KnowledgeFileMenu';
import type { KnowledgeFileMenuState } from './KnowledgeFileMenu';
import { KnowledgeToolbar } from './KnowledgeToolbar';
import { loadListLayout, nextSort, panelInRoom, saveListLayout, sortKnowledgeFiles } from './knowledgeColumns';
import type { KbColumn, KbListLayout, KbSort } from './knowledgeColumns';
import { deleteNames, filterKnowledgeFiles, knowledgeSummaryStatus, pruneSelection, selectionActions } from './knowledgeFileRows';
import { clickSelect, contextSelect, EMPTY_SELECTION, listMoveOf, moveSelect, selectedInOrder } from './knowledgeSelection';
import type { KbSelection, SelectMods } from './knowledgeSelection';
import { matchesShortcut } from '../../store/shortcutStore';
import { isMac } from '../../utils/keyLabels';
import { isComposingKey } from '../../utils/imeKeys';
import { isWebClient } from '../../utils/webClient';
import { useAddKnowledgeFiles } from './useAddKnowledgeFiles';
import { useKnowledgeFiles } from './useKnowledgeFiles';

export const KnowledgeHeader: React.FC<{ kbId: string }> = ({ kbId }) => {
  const t = useI18nStore((s) => s.t);
  const { base, status } = useKnowledgeStore(useShallow((s) => ({ base: s.bases.find((kb) => kb.id === kbId), status: s.statuses[kbId] })));
  const handheld = useHandheld();
  const indexing = status?.state === 'indexing' && status.total > 0;
  const { pickFiles, adding } = useAddKnowledgeFiles(kbId);
  return (
    <ChatHeaderRow named>
      {!handheld && <Library size={16} style={{ flexShrink: 0 }} />}
      <Text fw={600} fz="var(--font-size-md)" truncate="end">{base?.name ?? ''}</Text>
      {!handheld && (
        <Text fz="var(--font-size-sm)" c="var(--text-muted)" truncate="start" flex="1 1 0" ta="left" miw={0} title={base?.folder}>{base?.folder}</Text>
      )}
      <Group gap={6} wrap="nowrap" ml="auto" style={{ flexShrink: 0 }}>
        {indexing && (
          <Group gap={6} wrap="nowrap">
            <Loader size={12} color="var(--text-muted)" />
            <Text fz="var(--font-size-sm)" c="var(--text-muted)" className="tabular-nums">
              {fillTemplate(t('kb.page.indexing'), { done: String(status.done), total: String(status.total) })}
            </Text>
          </Group>
        )}
        {adding && !indexing && <Loader size={14} color="var(--text-muted)" />}
        <AtComputer as="nothing">
          <ToolbarIconButton icon={FolderOpen} label={t('kb.page.showFolder')} onClick={() => { void knowledgeApi.openFolder(kbId); }} />
        </AtComputer>
        {handheld && <ToolbarIconButton data-kb-add="" icon={Plus} label={t('kb.page.add')} disabled={adding} onClick={pickFiles} />}
      </Group>
    </ChatHeaderRow>
  );
};

export const KB_REGION_FOCUS = '[data-kb-files] tbody tr[tabindex="0"] || [data-kb-files] [role="row"][tabindex="0"] || [data-kb-add]';

interface KnowledgePageProps {
  kbId: string;
}

export const KnowledgePage: React.FC<KnowledgePageProps> = ({ kbId }) => {
  const t = useI18nStore((s) => s.t);
  const locale = useI18nStore((s) => s.locale);
  const base = useKnowledgeStore((s) => s.bases.find((kb) => kb.id === kbId));
  const openKnowledge = useAppStore((s) => s.openKnowledge);
  const askKnowledgeFiles = useAppStore((s) => s.askKnowledgeFiles);
  const { files, loaded, analysis, reload } = useKnowledgeFiles(kbId);
  const [selection, setSelection] = useState<KbSelection>(EMPTY_SELECTION);
  const { selected } = selection;
  const [focusTick, setFocusTick] = useState(0);
  const [detailPath, setDetailPath] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [contentSearch, setContentSearch] = useState(false);
  const [contentQuery, setContentQuery] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null);
  const { pickFiles, adding } = useAddKnowledgeFiles(kbId, reload);
  const handheld = useHandheld();
  const [selecting, setSelecting] = useState(false);
  const startSelecting = useCallback((on: boolean) => {
    setSelection(EMPTY_SELECTION);
    setSelecting(on);
  }, []);
  useBackCloses(handheld && selecting, () => startSelecting(false));
  const [menu, setMenu] = useState<KnowledgeFileMenuState | null>(null);

  useEffect(() => {
    if (!base && useKnowledgeStore.getState().bases.length > 0) openKnowledge(null);
  }, [base, openKnowledge]);

  useEffect(() => {
    if (detailPath && !files.some((file) => file.path === detailPath)) setDetailPath(null);
  }, [files, detailPath]);

  const [layout, setLayout] = useState<KbListLayout>(loadListLayout);
  const updateLayout = useCallback((change: (current: KbListLayout) => KbListLayout, save: boolean) => {
    setLayout((current) => {
      const next = change(current);
      if (save) saveListLayout(next);
      return next;
    });
  }, []);
  const sortAs = useCallback((sort: KbSort) => updateLayout((current) => ({ ...current, sort }), true), [updateLayout]);
  const sortBy = useCallback((column: KbColumn) => updateLayout((current) => ({ ...current, sort: nextSort(current.sort, column) }), true), [updateLayout]);
  const resizeColumn = useCallback((column: KbColumn, width: number, done: boolean) => {
    updateLayout((current) => ({ ...current, widths: { ...current.widths, [column]: width } }), done);
  }, [updateLayout]);
  const [pageRef, room] = useElementWidth();
  const panel = panelInRoom(room, layout.panel);
  const resizePanel = useCallback((width: number, done: boolean) => {
    updateLayout((current) => ({ ...current, panel: panelInRoom(room, width).width }), done);
  }, [room, updateLayout]);

  const listFilter = useDeferredValue(filter);
  const shown = useMemo(
    () => sortKnowledgeFiles(filterKnowledgeFiles(files, listFilter), layout.sort, (file) => knowledgeSummaryStatus(file, analysis[file.path]), locale),
    [files, listFilter, layout.sort, analysis, locale],
  );
  useEffect(() => {
    setSelection((current) => {
      const next = pruneSelection(current.selected, shown);
      return next.size === current.selected.size ? current : { ...current, selected: next };
    });
  }, [shown]);
  const order = useMemo(() => shown.map((file) => file.path), [shown]);
  const { withAi, inQueue } = selectionActions(selected, files, analysis);
  const detailFile = detailPath ? files.find((file) => file.path === detailPath) : undefined;
  const picked = selectedInOrder(selected, order);
  const selectAll = useCallback((all: boolean) => {
    setSelection((current) => ({ ...current, selected: new Set(all ? order : []) }));
  }, [order]);
  const clearSelection = useCallback(() => setSelection((current) => ({ ...current, selected: new Set() })), []);
  const openFile = useCallback((rel: string) => {
    if (isWebClient()) setDetailPath(rel);
    else void knowledgeApi.openFile(kbId, rel);
  }, [kbId]);

  const toggle = useCallback((rel: string) => {
    setSelection((current) => clickSelect(current, rel, { toggle: true, range: false }, order));
  }, [order]);

  const rowClick = useCallback((rel: string, mods: SelectMods) => {
    setSelection((current) => clickSelect(current, rel, mods, order));
    const plain = !mods.toggle && !mods.range;
    setDetailPath((current) => (plain || current !== null ? rel : current));
  }, [order]);

  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const detailRef = useRef(detailPath);
  detailRef.current = detailPath;

  const listKey = useCallback((rel: string, event: React.KeyboardEvent, page: number) => {
    if (isComposingKey(event.nativeEvent)) return;
    const mods = { toggle: isMac ? event.metaKey : event.ctrlKey, range: event.shiftKey };
    const state = selectionRef.current;
    const { selected: now } = state;
    const current = { ...state, focus: state.focus ?? rel };
    const handled = (next: KbSelection | null, moveFocus: boolean): void => {
      event.preventDefault();
      event.stopPropagation();
      if (!next) return;
      setSelection(next);
      if (detailRef.current !== null && next.focus !== null) setDetailPath(next.focus);
      if (moveFocus) setFocusTick((tick) => tick + 1);
    };
    const move = listMoveOf(event.key);
    if (move) return handled(moveSelect(current, move, mods, order, page), true);
    const focus = current.focus;
    if (event.key === ' ') {
      handled(clickSelect(current, focus, { toggle: mods.toggle, range: false }, order), false);
      if (!mods.toggle) setDetailPath(focus);
      return;
    }
    if (event.key === 'Enter') {
      handled(null, false);
      openFile(focus);
      return;
    }
    if (mods.toggle && !mods.range && event.key.toLowerCase() === 'a') return handled({ ...current, selected: new Set(order) }, false);
    if (event.key === 'Escape' && now.size > 0) return handled({ ...current, selected: new Set() }, false);
    if (matchesShortcut(event.nativeEvent, 'files.delete') && now.size > 0) {
      handled(null, false);
      if (!isWebClient()) setConfirmDelete(selectedInOrder(now, order));
    }
  }, [order, openFile]);

  const openMenu = useCallback((rel: string, at: MenuAnchor) => {
    const next = contextSelect(selectionRef.current, rel);
    setSelection(next);
    setMenu({ ...at, rels: selectedInOrder(next.selected, order) });
  }, [order]);
  const closeMenu = useCallback(() => setMenu(null), []);
  const refocusList = useCallback(() => setFocusTick((tick) => tick + 1), []);
  const closePanel = useCallback(() => {
    setDetailPath(null);
    refocusList();
  }, [refocusList]);
  const menuActions = menu ? selectionActions(new Set(menu.rels), files, analysis) : { withAi: [], inQueue: [] };

  const analyze = useCallback((rels: string[], model: string) => {
    if (rels.length > 0) void knowledgeApi.analyze(kbId, rels, model);
  }, [kbId]);

  const clearSummary = useCallback((rels: string[]) => {
    void knowledgeApi.clearAi(kbId, rels).then(reload);
  }, [kbId, reload]);

  const deleteFiles = useCallback((rels: string[]) => {
    setConfirmDelete(null);
    void knowledgeApi.deleteFiles(kbId, rels).then((removed) => {
      reload();
      if (removed < rels.length) {
        showAppNotice({ level: 'warning', message: fillTemplate(t('kb.page.deleteFailed'), { count: String(rels.length - removed) }) });
      }
    });
  }, [kbId, reload, t]);

  const withPicked = (action: (rels: string[]) => void) => () => {
    action(picked);
    startSelecting(false);
  };
  const searching = contentSearch && (!handheld || contentQuery.trim() !== '');
  const under = underPanel(!handheld && detailFile !== undefined && panel.covers);

  return (
    <Flex ref={pageRef} h="100%" miw={0} pos="relative" style={{ overflow: 'hidden' }}>
      <Stack gap={8} flex={1} miw={0} px={handheld ? '1rem' : 20} pt={4} pb={8} inert={under.inert} style={{ overflow: 'hidden', ...under.style }}>
        {handheld ? loaded && files.length > 0 && (
          <KnowledgeListBar
            query={filter}
            onQuery={(query) => { setFilter(query); setContentQuery(query); }}
            inContent={contentSearch}
            onInContent={setContentSearch}
            count={shown.length}
            sort={layout.sort}
            onSort={sortAs}
            picked={selecting ? picked.length : null}
            onSelecting={startSelecting}
            onSelectAll={selectAll}
            t={t}
          />
        ) : (
          <KnowledgeToolbar
            adding={adding}
            onAdd={pickFiles}
            picked={picked.length}
            analyzing={inQueue.length}
            summarized={withAi.length}
            onAsk={() => askKnowledgeFiles(kbId, picked)}
            onAnalyze={(model) => analyze(picked, model)}
            onCancel={() => { void knowledgeApi.cancelAnalysis(kbId, inQueue); }}
            onClear={() => clearSummary(withAi)}
            onDelete={() => setConfirmDelete(picked)}
            inContent={contentSearch}
            onInContent={(inContent) => {
              setSelection(EMPTY_SELECTION);
              setContentSearch(inContent);
            }}
            query={contentSearch ? contentQuery : filter}
            onQuery={contentSearch ? setContentQuery : setFilter}
            t={t}
          />
        )}

        {searching ? (
          <KnowledgeContentSearch kbId={kbId} query={contentQuery} openPath={detailPath} onOpen={setDetailPath} t={t} />
        ) : !loaded ? (
          <Loader size="sm" m="md" />
        ) : files.length === 0 ? (
          <Stack align="center" justify="center" gap={8} py={48} c="var(--text-muted)">
            <FilePlus size={28} />
            <Text fz="var(--font-size-md)" fw={600} c="var(--mantine-color-text)">{t('kb.page.empty.title')}</Text>
            <Text fz="var(--font-size-sm)" c="var(--text-muted)" ta="center" maw={420}>{t(handheld ? 'kb.page.empty.detail.phone' : 'kb.page.empty.detail')}</Text>
          </Stack>
        ) : handheld && shown.length === 0 ? (
          <Text fz="var(--font-size-sm)" c="var(--text-muted)" py={24} ta="center" flex={1}>{t('kb.list.noName')}</Text>
        ) : handheld ? (
          <KnowledgeFileList
            files={shown}
            analysis={analysis}
            picked={selecting ? selected : null}
            byCreated={layout.sort.column === 'created'}
            onPress={selecting ? toggle : setDetailPath}
            onMenu={openMenu}
            label={base?.name ?? ''}
            locale={locale}
            t={t}
          />
        ) : (
          <KnowledgeFileTable
            kbId={kbId}
            files={shown}
            analysis={analysis}
            selected={selected}
            focusPath={selection.focus}
            focusTick={focusTick}
            onToggle={toggle}
            onSelectAll={selectAll}
            onClearSelection={clearSelection}
            detailPath={detailPath}
            onRowClick={rowClick}
            onRowOpen={openFile}
            onRowKey={listKey}
            onMenu={openMenu}
            sort={layout.sort}
            onSort={sortBy}
            widths={layout.widths}
            onResize={resizeColumn}
            locale={locale}
            t={t}
          />
        )}
        {handheld && selecting && (
          <KnowledgePickedBar
            count={picked.length}
            analyzing={inQueue.length > 0}
            onAsk={withPicked((rels) => askKnowledgeFiles(kbId, rels))}
            onAnalyze={(model) => withPicked((rels) => analyze(rels, model))()}
            onCancel={withPicked(() => { void knowledgeApi.cancelAnalysis(kbId, inQueue); })}
            {...(isWebClient() ? {} : { onDelete: () => setConfirmDelete(picked) })}
            t={t}
          />
        )}
      </Stack>

      {handheld ? (
        <KnowledgeFileSheet
          kbId={kbId}
          file={detailFile ?? null}
          analysis={detailFile && analysis[detailFile.path]}
          onAnalyze={analyze}
          onClear={clearSummary}
          onClose={() => setDetailPath(null)}
          onAsk={(rel) => {
            setDetailPath(null);
            askKnowledgeFiles(kbId, [rel]);
          }}
          locale={locale}
          t={t}
        />
      ) : detailFile && (
        <KnowledgeFileDetailPanel
          kbId={kbId}
          file={detailFile}
          analysis={analysis[detailFile.path]}
          onAnalyze={analyze}
          onClear={clearSummary}
          onClose={closePanel}
          width={panel.width}
          covers={panel.covers}
          onResize={resizePanel}
          t={t}
        />
      )}

      <KnowledgeFileMenu
        menu={menu}
        onClose={closeMenu}
        onEscape={refocusList}
        withAi={menuActions.withAi}
        inQueue={menuActions.inQueue}
        onPreview={setDetailPath}
        onOpenFile={(rel) => { void knowledgeApi.openFile(kbId, rel); }}
        onReveal={(rel) => { void knowledgeApi.revealFile(kbId, rel); }}
        onAsk={(rels) => askKnowledgeFiles(kbId, rels)}
        onAnalyze={analyze}
        onCancel={(rels) => { void knowledgeApi.cancelAnalysis(kbId, rels); }}
        onClear={clearSummary}
        onDelete={setConfirmDelete}
        t={t}
      />

      <WebDialog
        open={confirmDelete !== null}
        title={fillTemplate(t('kb.page.deleteConfirm.title'), { count: String(confirmDelete?.length ?? 0) })}
        description={`${deleteNames(confirmDelete ?? [], t)}${t('kb.page.deleteConfirm.detail')}`}
        confirmText={t('kb.page.delete')}
        cancelText={t('kb.page.cancel')}
        danger
        onConfirm={() => { if (confirmDelete) deleteFiles(confirmDelete); }}
        onCancel={() => setConfirmDelete(null)}
      />
    </Flex>
  );
};
