import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Stack, Tooltip } from '@mantine/core';
import { useVirtualizer } from '@tanstack/react-virtual';
import { measureElementKeepLast, observeRectKeepLast } from '../utils/virtualKeepLast';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { noteConversationOpened } from '../store/recapStore';
import { dropQuestionOfRemovedConversation } from '../store/useAgentRunStore';
import type { BatchCaptureFormat, OutputFile } from '../../../shared/types';
import { folderKey } from '../../../shared/conversationFolders';
import { ToolbarIconButton, ToolbarSearchButton } from './PanelToolbar';
import { SidebarActionRow } from './SidebarActionRow';
import { SidebarTop } from './SidebarTop';
import { SidebarFoot } from './SidebarDock';
import { SidebarRail } from './SidebarRail';
import { SidebarResizeHandle } from './SidebarResizeHandle';
import { sidebarWidthCss } from './sidebarWidth';
import { EmptyState } from './EmptyState';
import { WebDialog } from './WebDialog';
import { GroupHeader } from './GroupHeader';
import { Download, FolderPlus, MessageSquare, PanelLeftClose, Plus, SquarePen } from 'lucide-react';
import { BatchExportStrip } from './sidebar/BatchExportStrip';
import { useBatchExport } from './sidebar/useBatchExport';
import { fileApi } from '../api/electronApi';
import { categoryAiSource } from '../../../shared/aiName';
import { FileItem } from './sidebar/FileItem';
import { awaitingConversations, useAgentConfirmStore } from '../store/agentConfirmStore';
import { FileContextMenu } from './sidebar/FileContextMenu';
import { useSidebarFileActions } from './sidebar/useSidebarFileActions';
import { useConversationTrash } from './sidebar/useConversationTrash';
import { useConversationMenuBridge } from './sidebar/conversationMenuBridge';
import { RecentlyDeletedRow } from './sidebar/RecentlyDeletedRow';
import { RecentlyDeletedDialog } from './sidebar/RecentlyDeletedDialog';
import { fillTemplate } from '../../../shared/fillTemplate';
import { pathsToDrag, useConversationImport } from './sidebar/useConversationImport';
import { SidebarImportMenu } from './sidebar/SidebarImportMenu';
import { SidebarFilterMenu } from './sidebar/SidebarFilterMenu';
import { FolderRow } from './sidebar/FolderRow';
import { SectionRow } from './sidebar/SectionRow';
import { SectionActionButton } from './sidebar/SectionActionButton';
import { FolderContextMenu, KnowledgeContextMenu } from './sidebar/FolderMenus';
import { KnowledgeRow } from './sidebar/KnowledgeRow';
import { useSidebarKnowledge } from './sidebar/useSidebarKnowledge';
import { SidebarSelectionBar, SelectionContextMenu } from './sidebar/SidebarSelection';
import { folderLabel } from './sidebar/folderActions';
import { useConversationFolders } from './sidebar/useConversationFolders';
import { useFolderDrop } from './sidebar/useFolderDrop';
import { FileDropZone } from './chat/FileDropZone';
import { markInternalFileDrag } from '../utils/internalFileDrag';
import { createSidebarKeyDownHandler, folderKeyActionsFor } from './sidebar/sidebarKeyNav';
import { showConversation } from '../hooks/openConversationFile';
import { useMultiSelect } from '../hooks/useMultiSelect';
import { useConversationMoves } from '../store/conversationMoves';
import { useSidebarViewStore } from '../store/sidebarViewStore';
import { movedPathFor } from '../../../shared/conversationMove';
import { useReloadOpenConversation } from '../hooks/useReloadOpenConversation';
import { useRunsElsewhere } from '../hooks/useRunsElsewhere';
import { useFormatTime } from '../hooks/useFormatTime';
import { useScrollEdgeFade } from '../hooks/useScrollEdgeFade';
import {
  buildSidebarRows, focusableRowKeys, knowledgeOfRowKey, knowledgeRowKey, sectionOfFile, sectionRowKey, sidebarRowKey,
} from '../utils/timeGroups';
import { focusRowWhenDrawn, useRovingRow } from './sidebar/useRovingRow';
import { menuAnchorUnderRow } from '../utils/rowSwipe';
import type { SidebarSectionKey } from '../utils/timeGroups';
import { folderRowKey } from '../utils/sidebarOrder';
import { useSidebarLayoutStore } from '../store/sidebarLayoutStore';
import { useSidebarDrawerStore } from '../store/sidebarDrawerStore';
import { useHandheld } from '../hooks/useHandheld';
import { useNarrowWindow } from '../hooks/useNarrowWindow';
import { providerIconFor } from '../config/providerIcons';
import type { ModelIcon } from '../config/models';
import type { MenuAnchor } from './RowMoreButton';
import { useSelectionActions } from './sidebar/useSelectionActions';
import { containsActiveElement } from '../utils/domUtils';
import { useResolvedCombo } from '../store/shortcutStore';
import { comboLabel } from '../../../shared/shortcuts';
import { isMac } from '../utils/keyLabels';
import { isWebClient } from '../utils/webClient';
import { useShortcutAction } from '../shortcuts/useShortcutAction';

interface SidebarProps {
  onNewConversation: () => void;
  newChatOpen: boolean;
  onOpenSearch: () => void;
  onOpenedByClick?: (path: string) => void;
}

const FILE_ROW_HEIGHT = 36;
const HEADER_ROW_HEIGHT = 26;
const SECTION_ROW_HEIGHT = 32;
const SECTION_GAP = 10;
const FOLDER_ROW_HEIGHT = 36;
const ROW_INSET = 6;
const HEADER_INSET = 15;
const FOLDER_CHILD_INSET = 32;

export const Sidebar = React.memo<SidebarProps>(({ onNewConversation, newChatOpen, onOpenSearch, onOpenedByClick }) => {
  const { files, selectedFile, selectFile, setFileContent, setFiles, unreadFilePaths, byokModels, byokGroupModels } = useAppStore(
    useShallow((s) => ({
      files: s.files,
      selectedFile: s.selectedFile,
      selectFile: s.selectFile,
      setFileContent: s.setFileContent,
      setFiles: s.setFiles,
      unreadFilePaths: s.unreadFilePaths,
      byokModels: s.byokModels,
      byokGroupModels: s.byokGroupModels,
    })),
  );
  const {
    collapsedSections, storedCollapsed, providerFilter: chosenProvider, width,
    setSectionCollapsed, toggleSection, setStoredCollapsed, toggleStoredCollapsed, setProviderFilter,
  } = useSidebarLayoutStore(
    useShallow((s) => ({
      collapsedSections: s.collapsedSections,
      storedCollapsed: s.collapsed,
      width: s.width,
      providerFilter: s.providerFilter,
      setSectionCollapsed: s.setSectionCollapsed,
      toggleSection: s.toggleSection,
      setStoredCollapsed: s.setCollapsed,
      toggleStoredCollapsed: s.toggleCollapsed,
      setProviderFilter: s.setProviderFilter,
    })),
  );
  const confirmQueue = useAgentConfirmStore((s) => s.queue);
  const awaitingKey = useAppStore((s) => [...awaitingConversations(confirmQueue, s.pendingTurns)].sort().join('\n'));
  const awaitingPaths = useMemo(() => new Set(awaitingKey ? awaitingKey.split('\n') : []), [awaitingKey]);
  const narrowWindow = useNarrowWindow();
  const handheld = useHandheld();
  const { setDrawerOpen, toggleDrawer } = useSidebarDrawerStore(
    useShallow((s) => ({ setDrawerOpen: s.setOpen, toggleDrawer: s.toggle })),
  );
  const sidebarCollapsed = storedCollapsed && !narrowWindow;
  const setSidebarCollapsed = useCallback((collapsed: boolean): void => {
    if (narrowWindow) setDrawerOpen(!collapsed);
    else setStoredCollapsed(collapsed);
  }, [narrowWindow, setDrawerOpen, setStoredCollapsed]);
  const toggleSidebar = narrowWindow ? toggleDrawer : toggleStoredCollapsed;
  const { t, locale } = useI18nStore(useShallow((s) => ({ t: s.t, locale: s.locale })));
  const selection = useMultiSelect();
  useConversationMoves((moves) => selection.rename((id) => movedPathFor(moves, id) ?? id));
  const fileItemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const sidebarViewportRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const fadeClass = useScrollEdgeFade(sidebarViewportRef, sidebarCollapsed);

  const loadFiles = useCallback(async () => {
    const latest = await fileApi.getList();
    setFiles(latest);
    return latest;
  }, [setFiles]);

  const [filesLoaded, setFilesLoaded] = useState(false);
  useEffect(() => {
    void loadFiles().finally(() => setFilesLoaded(true));
    const unsub = window.electronAPI.onFileListUpdate((nextFiles) => {
      setFiles(nextFiles, { markUnread: true });
      dropQuestionOfRemovedConversation(nextFiles.map((file) => file.path));
    });
    return unsub;
  }, [loadFiles, setFiles]);

  useReloadOpenConversation();
  useRunsElsewhere();

  const newChatCombo = useResolvedCombo('chat.newConversation');

  const folderState = useConversationFolders(files, selectedFile?.path ?? null, t);
  const { folders, open: openFolders } = folderState;
  const renamingFolderAi = useMemo(() => {
    const name = folderState.renaming;
    if (!name) return null;
    const titles = files.filter((file) => file.folder === name).map((file) => file.preview);
    return categoryAiSource('chat', name, titles, folders.map((folder) => folder.name));
  }, [folderState.renaming, files, folders]);
  const view = useSidebarViewStore((s) => s.view);
  const compareTitles = useMemo(() => new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }).compare, [locale]);

  const knowledge = useSidebarKnowledge(t);
  const { rows, rowIndexByFileIndex, visibleFiles, providers, providerFilter } = useMemo(() => buildSidebarRows(files, new Date(), {
    folders, expanded: openFolders, view, compareTitles, folderLabel: (folder) => folderLabel(folder.name, t),
    collapsed: collapsedSections, provider: chosenProvider,
    knowledge: isWebClient() && knowledge.rows.length === 0 ? undefined : knowledge.rows,
  }), [files, folders, openFolders, view, compareTitles, t, collapsedSections, chosenProvider, knowledge.rows]);

  const openFile = selectedFile ? files.find((file) => file.path === selectedFile.path) ?? null : null;
  const openSection: SidebarSectionKey | null = openFile ? sectionOfFile(openFile) : null;
  useEffect(() => {
    if (openSection) setSectionCollapsed(openSection, false);
    if (openSection === 'conversations' && providerFilter && openFile?.provider !== providerFilter) setProviderFilter(null);
  }, [selectedFile?.path, openSection, setSectionCollapsed]);

  const flowLabel = t('chat.command.providerLabel');
  const providerIcon = useMemo(() => {
    const extra = [...byokModels, ...byokGroupModels];
    const cache = new Map<string, ModelIcon>();
    return (provider: string | undefined): ModelIcon => {
      const key = provider ?? '';
      const hit = cache.get(key);
      if (hit) return hit;
      const icon = providerIconFor(provider, extra, flowLabel);
      cache.set(key, icon);
      return icon;
    };
  }, [byokModels, byokGroupModels, flowLabel]);
  const selectableIds = useMemo(() => visibleFiles.map((f) => f.path), [visibleFiles]);
  const navKeys = useMemo(() => focusableRowKeys(rows), [rows]);
  const rowKeyOf = useCallback((node: Element): string | null => {
    const item = node.closest('[role="treeitem"]');
    for (const [key, el] of fileItemRefs.current.entries()) if (el === item) return key;
    return null;
  }, []);
  const roving = useRovingRow(navKeys, knowledge.openId ? knowledgeRowKey(knowledge.openId) : selectedFile?.path ?? null, rowKeyOf);
  const isTabStop = (key: string): boolean => selection.selectMode || roving.tabKey === key;

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => sidebarViewportRef.current,
    estimateSize: (index) => {
      const kind = rows[index]?.kind;
      if (kind === 'header') return HEADER_ROW_HEIGHT;
      if (kind === 'section') return SECTION_ROW_HEIGHT + (index > 0 ? SECTION_GAP : 0);
      return kind === 'folder' || kind === 'knowledge' ? FOLDER_ROW_HEIGHT : FILE_ROW_HEIGHT;
    },
    getItemKey: (index) => {
      const row = rows[index];
      return row ? sidebarRowKey(row) : index;
    },
    overscan: 5,
    observeElementRect: observeRectKeepLast,
    measureElement: measureElementKeepLast,
  });

  const scrollToFileIndex = useCallback((fileIndex: number) => {
    const rowIndex = rowIndexByFileIndex[fileIndex];
    if (rowIndex === undefined) return;
    rowVirtualizer.scrollToIndex(rowIndex, { align: 'auto' });
  }, [rowIndexByFileIndex, rowVirtualizer]);

  const scrollToKey = useCallback((key: string) => {
    const index = rows.findIndex((row) => sidebarRowKey(row) === key);
    if (index >= 0) rowVirtualizer.scrollToIndex(index, { align: 'auto' });
  }, [rows, rowVirtualizer]);

  useEffect(() => {
    if (!folderState.renaming) return;
    setSidebarCollapsed(false);
    setSectionCollapsed('folders', false);
    scrollToKey(folderRowKey(folderState.renaming));
  }, [folderState.renaming, rows]);

  const getFocusedFile = useCallback((): OutputFile | null => {
    const active = document.activeElement;
    if (!(active instanceof HTMLDivElement)) return null;

    for (const [path, node] of fileItemRefs.current.entries()) {
      if (node !== active) continue;
      return visibleFiles.find((file) => file.path === path)
        ?? files.find((file) => file.path === path)
        ?? null;
    }
    return null;
  }, [files, visibleFiles]);

  const handleSelect = useCallback((file: OutputFile): Promise<void> => {
    noteConversationOpened(file.path);
    return showConversation(file);
  }, []);

  const handleRowClick = useCallback((file: OutputFile, mods: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
    const result = selection.selectClick(file.path, {
      ctrlKey: mods.ctrlKey || mods.metaKey,
      shiftKey: mods.shiftKey,
      orderedIds: selectableIds,
    });
    if (result !== 'open') return;
    onOpenedByClick?.(file.path);
    void handleSelect(file);
  }, [selection, selectableIds, handleSelect, onOpenedByClick]);

  const handleImportFiles = useConversationImport(handleSelect);
  const handleOpenImported = useCallback((path: string): void => {
    void fileApi.getList().then((list) => {
      const file = list.find((entry) => entry.path === path);
      if (file) void handleSelect(file);
    });
  }, [handleSelect]);

  const handleDragOut = useCallback((file: OutputFile) => {
    const paths = pathsToDrag(file.path, selection.selectMode, selection.selectedIds, selectableIds);
    markInternalFileDrag(paths);
    fileApi.startDrag(paths);
  }, [selection.selectMode, selection.selectedIds, selectableIds]);
  const drop = useFolderDrop({ files, moveTo: folderState.moveTo });

  useEffect(() => {
    if (!selection.selectMode) selection.setAnchor(selectedFile?.path ?? null);
  }, [selectedFile?.path, selection.selectMode, selection.setAnchor]);

  const trash = useConversationTrash({
    visibleFiles, selectedFile, selectFile, setFileContent, onSelect: handleSelect,
    viewportRef: sidebarViewportRef, fileItemRefs, getFocusedFile,
  });

  const handleBulkDelete = useCallback(async () => {
    const paths = visibleFiles.filter((file) => selection.selectedIds.has(file.path)).map((file) => file.path);
    if (paths.length === 0) return;
    selection.exit();
    await trash.deleteConversations(paths, false);
  }, [visibleFiles, selection, trash.deleteConversations]);

  useShortcutAction('files.delete', () => {
    if (!selection.selectMode || selection.count === 0) return;
    void handleBulkDelete();
  }, 'chat');

  const {
    editingPath, editingText, setEditingText,
    contextMenu, setContextMenu,
    openContextMenu, startEditH1, startDelete,
    handleCommitEdit, handleCancelEdit,
  } = useSidebarFileActions({
    loadFiles, deleteConversations: trash.deleteConversations,
  });
  const closeContextMenu = useCallback(() => setContextMenu(null), [setContextMenu]);
  const handleOpenMenuAt = useCallback((file: OutputFile, at: MenuAnchor) => {
    setContextMenu((current) => (current?.file.path === file.path ? null : { ...at, file }));
  }, [setContextMenu]);

  const setPinned = useCallback((paths: string[], pinned: boolean) => {
    if (paths.length === 0) return;
    void fileApi.setPinned(paths, pinned);
  }, []);
  const handleTogglePin = useCallback((file: OutputFile) => {
    setPinned([file.path], !file.pinned);
  }, [setPinned]);

  const batch = useBatchExport();
  const exportOneCard = useCallback((format: BatchCaptureFormat, file: OutputFile) => {
    void batch.exportCards(format, [file]);
  }, [batch.exportCards]);
  const picked = useSelectionActions({
    selectMode: selection.selectMode, selectedIds: selection.selectedIds, visibleFiles, setPinned,
    exportZip: batch.exportZip, exportCards: batch.exportCards,
    moveTo: folderState.moveTo, createFolder: folderState.createFolder, t,
  });
  const { pickedFiles, setSelectionMenu } = picked;
  const selectionProps = {
    picked: pickedFiles, folders, selectionPin: picked.selectionPin, onPin: picked.pinSelection,
    onAction: picked.runSelectionAction, onMove: picked.moveSelection, onMoveToNew: picked.moveSelectionToNew,
    onDelete: () => { void handleBulkDelete(); }, t,
  };

  useConversationMenuBridge({
    selectedFile, files, onNewConversation, onTogglePin: handleTogglePin,
    onEditTitle: startEditH1, onExportCards: exportOneCard, onDelete: startDelete,
    folders, onMoveToFolder: folderState.moveTo, onMoveToNewFolder: folderState.createFolder,
  });

  const handleOpenMenu = useCallback((e: React.MouseEvent<HTMLElement>, file: OutputFile) => {
    if (!selection.selectMode) {
      openContextMenu(e, file);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (!selection.isSelected(file.path)) selection.toggle(file.path);
    setSelectionMenu({ x: e.clientX, y: e.clientY });
  }, [selection, openContextMenu]);

  const handleStartSelection = useCallback((file: OutputFile) => {
    selection.enter();
    selection.toggle(file.path);
    selection.setAnchor(file.path);
    setContextMenu(null);
  }, [selection, setContextMenu]);

  const registerItemRef = useCallback((path: string, node: HTMLDivElement | null) => {
    if (node) {
      fileItemRefs.current.set(path, node);
      return;
    }
    fileItemRefs.current.delete(path);
  }, []);

  const permanentOpen = Boolean(trash.pendingPermanent);
  useEffect(() => {
    if (!selectedFile?.path || permanentOpen || editingPath) return;
    const idx = visibleFiles.findIndex((f) => f.path === selectedFile.path);
    if (idx >= 0) scrollToFileIndex(idx);
    if (!containsActiveElement(sidebarViewportRef.current)) return;
    const activeItem = fileItemRefs.current.get(selectedFile.path);
    if (!activeItem || document.activeElement === activeItem) return;
    window.requestAnimationFrame(() => {
      fileItemRefs.current.get(selectedFile.path ?? '')?.focus();
    });
  }, [selectedFile?.path, permanentOpen, editingPath]);

  useEffect(() => {
    if (!editingPath) return;
    setSidebarCollapsed(false);
    const editing = files.find((f) => f.path === editingPath);
    if (editing) setSectionCollapsed(sectionOfFile(editing), false);
    const idx = visibleFiles.findIndex((f) => f.path === editingPath);
    if (idx >= 0) scrollToFileIndex(idx);
  }, [editingPath, visibleFiles, sidebarCollapsed]);

  useEffect(() => {
    if (!sidebarCollapsed) return;
    if (selection.selectMode) selection.exit();
    closeContextMenu();
    folderState.closeFolderMenu();
  }, [sidebarCollapsed]);

  useShortcutAction('view.toggleSidebar', toggleSidebar, 'chat');
  const toggleSidebarCombo = comboLabel(useResolvedCombo('view.toggleSidebar'), isMac);
  const withCombo = (label: string): string => (toggleSidebarCombo ? `${label} (${toggleSidebarCombo})` : label);

  const formatTime = useFormatTime();
  const unreadLabel = t('sidebar.unread');
  const awaitingLabel = t('sidebar.awaitingConfirm');
  const turnsLabel = t('chat.turns');
  const rowDetail = (file: OutputFile, time: string): string => [
    file.provider,
    formatTime(time),
    (file.turns ?? 1) > 1 ? fillTemplate(turnsLabel, { count: String(file.turns) }) : '',
  ].filter(Boolean).join(' · ');
  const moreLabel = t('common.moreActions');
  const openMenuPath = contextMenu?.file.path ?? null;
  const swipeMore = t('rowSwipe.more');
  const swipeDelete = t('common.delete');
  const swipePin = t('context.pin');
  const swipeUnpin = t('context.unpin');
  const swipeLabels = useMemo(
    () => ({ more: swipeMore, delete: swipeDelete, pin: swipePin, unpin: swipeUnpin }),
    [swipeMore, swipeDelete, swipePin, swipeUnpin],
  );
  const folderKeys = useMemo(() => folderKeyActionsFor(rows, openFolders, {
    setOpen: folderState.setFolderOpen, renameFolder: folderState.startRename, deleteFolder: folderState.deleteFolder,
  }), [rows, openFolders, folderState.setFolderOpen, folderState.startRename, folderState.deleteFolder]);
  const emptySections = useMemo(
    () => new Set(rows.flatMap((row) => (row.kind === 'section' && row.empty ? [row.key] : []))),
    [rows],
  );
  const sectionKeys = useMemo(() => ({
    isCollapsed: (section: SidebarSectionKey) => collapsedSections.has(section),
    setCollapsed: (section: SidebarSectionKey, collapsed: boolean) => {
      if (emptySections.has(section)) return;
      setSectionCollapsed(section, collapsed);
    },
  }), [collapsedSections, setSectionCollapsed, emptySections]);
  const newFolderLabel = t('sidebar.folder.new');
  const newKnowledgeLabel = t('sidebar.knowledge.add');
  const startNewFolder = useCallback(() => { void folderState.createFolder(); }, [folderState.createFolder]);
  const addKnowledge = useCallback(() => { void knowledge.add(); }, [knowledge.add]);
  const knowledgeKeys = useMemo(() => {
    const byId = (id: string) => knowledge.rows.find((base) => base.id === id);
    return {
      open: (id: string) => { const base = byId(id); if (base) knowledge.open(base); },
      rename: (id: string) => { const base = byId(id); if (base) knowledge.startRename(base); },
    };
  }, [knowledge.rows, knowledge.open, knowledge.startRename]);
  const sectionActions = (key: SidebarSectionKey): React.ReactNode => {
    if (key === 'knowledge') return isWebClient() ? null : <SectionActionButton icon={Plus} label={newKnowledgeLabel} onClick={addKnowledge} />;
    if (key === 'folders') return <SectionActionButton icon={FolderPlus} label={newFolderLabel} onClick={startNewFolder} />;
    if (key !== 'conversations') return null;
    return (
      <SidebarFilterMenu
        providers={providers}
        providerFilter={providerFilter}
        onProviderFilter={setProviderFilter}
        providerIcon={providerIcon}
        t={t}
      />
    );
  };

  const handleListKeyDown = createSidebarKeyDownHandler({
    editingPath: editingPath ?? folderState.renaming,
    dialogOpen: permanentOpen || trash.dialogOpen,
    visibleFiles,
    navKeys,
    fileItemRefs,
    scrollToKey,
    scrollToIndex: scrollToFileIndex,
    getFocusedFile,
    onSelect: handleSelect,
    onEditH1: startEditH1,
    onDelete: startDelete,
    onTogglePin: handleTogglePin,
    onCloseContextMenu: closeContextMenu,
    folders: folderKeys,
    sections: sectionKeys,
    knowledge: knowledgeKeys,
    onRowMenu: (key, row) => {
      const at = menuAnchorUnderRow(row.getBoundingClientRect());
      const kbId = knowledgeOfRowKey(key);
      const base = kbId ? knowledge.rows.find((b) => b.id === kbId) : undefined;
      if (base) { knowledge.openMenuAt(base, at); return; }
      const folder = folderKeys.folderFor(key);
      if (folder) { folderState.openFolderMenuAt(folder, at); return; }
      const file = visibleFiles.find((f) => f.path === key);
      if (file) handleOpenMenuAt(file, at);
    },
  });
  const drawnKeys = new Set(rowVirtualizer.getVirtualItems().map((item) => {
    const row = rows[item.index];
    return row ? sidebarRowKey(row) : '';
  }));
  const treeTakesTab = !selection.selectMode && roving.tabKey !== null && !drawnKeys.has(roving.tabKey);
  const handleTreeFocus = (e: React.FocusEvent<HTMLElement>): void => {
    if (e.target !== e.currentTarget) {
      roving.onFocus(e);
      return;
    }
    const key = roving.tabKey;
    if (!key) return;
    scrollToKey(key);
    focusRowWhenDrawn((k) => fileItemRefs.current.get(k), key);
  };

  const sidebarStyle = { borderRight: '1px solid var(--mantine-color-default-border)', overflow: 'hidden', position: 'relative' } as const;

  const dialogs = (
    <>
      {}
      <WebDialog
        open={permanentOpen}
        title={t('trash.permanent.title')}
        description={fillTemplate(t('trash.permanent.body'), { count: trash.pendingPermanent?.paths.length ?? 0 })}
        confirmText={t('trash.permanent.confirm')}
        cancelText={t('dialog.cancel')}
        danger
        onConfirm={() => { void trash.confirmPermanent(); }}
        onCancel={trash.cancelPermanent}
      />

      <RecentlyDeletedDialog opened={trash.dialogOpen} onClose={trash.closeDialog} />
    </>
  );

  const resizeHandle = narrowWindow ? null : (
    <SidebarResizeHandle pane={paneRef} folded={sidebarCollapsed} onFold={setStoredCollapsed} label={t('a11y.c.chatSidebar')} />
  );

  const importMenu = <SidebarImportMenu onPickFiles={handleImportFiles} onOpenImported={handleOpenImported} t={t} />;

  if (sidebarCollapsed) {
    return (
      <FileDropZone
        onFiles={handleImportFiles}
        icon={Download}
        title={t('sidebar.import.dropTitle')}
        detail={t('sidebar.import.dropDetail')}
      >
        <SidebarRail
          expandLabel={withCombo(t('sidebar.expand'))}
          navLabel={t('a11y.c.chatSidebar')}
          onExpand={toggleSidebar}
          extra={dialogs}
          action={(
            <ToolbarIconButton
              icon={SquarePen}
              label={newChatCombo ? `${t('chat.new')} (${comboLabel(newChatCombo, isMac)})` : t('chat.new')}
              onClick={onNewConversation}
              current={newChatOpen}
            />
          )}
        >
          <ToolbarSearchButton label={t('sidebar.search.tooltip')} onClick={onOpenSearch} />
        </SidebarRail>
        {resizeHandle}
      </FileDropZone>
    );
  }

  return (
    <FileDropZone
      onFiles={handleImportFiles}
      icon={Download}
      title={t('sidebar.import.dropTitle')}
      detail={t('sidebar.import.dropDetail')}
    >
    <Stack
      component="nav"
      aria-label={t('a11y.c.chatSidebar')}
      data-region="sidebar"
      data-region-focus={'[role="tree"] [tabindex="0"], [role="tree"][tabindex="0"]'}
      gap={0}
      ref={paneRef}
      w={sidebarWidthCss(width)}
      bg="var(--panel-bg)"
      style={sidebarStyle}
    >
      <SidebarTop
        action={(
          <Tooltip label={comboLabel(newChatCombo, isMac)} position="bottom" disabled={!newChatCombo}>
            <SidebarActionRow
              icon={SquarePen}
              label={t('chat.new')}
              onClick={onNewConversation}
              current={newChatOpen}
              trailing={importMenu}
            />
          </Tooltip>
        )}
        more={importMenu}
      >
        <ToolbarSearchButton label={t('sidebar.search.tooltip')} onClick={onOpenSearch} />
        <ToolbarIconButton icon={PanelLeftClose} label={withCombo(t('sidebar.collapse'))} onClick={toggleSidebar} />
      </SidebarTop>

      <Box
        ref={sidebarViewportRef}
        flex={1}
        className={fadeClass}
        style={{ overflowY: 'auto', padding: '6px 0', display: 'flex', flexDirection: 'column' }}
        onKeyDown={selection.selectMode ? undefined : handleListKeyDown}
        {...drop.listDropProps}
      >
        {}
        {rows.length > 0 && (
          <Box
            role="tree"
            aria-label={t('a11y.c.chatList')}
            aria-multiselectable={selection.selectMode || undefined}
            tabIndex={treeTakesTab ? 0 : undefined}
            onFocus={handleTreeFocus}
            style={{ height: `${rowVirtualizer.getTotalSize()}px`, flexShrink: 0, position: 'relative', outline: 'none' }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const row = rows[virtualRow.index];
              if (!row) return null;
              let padding = `2px ${ROW_INSET}px`;
              if (row.kind === 'header') padding = `0 ${ROW_INSET}px 0 ${handheld ? `calc(${ROW_INSET}px + 0.75rem)` : `${HEADER_INSET}px`}`;
              else if (row.kind === 'section') padding = `${virtualRow.index > 0 ? SECTION_GAP : 0}px ${ROW_INSET}px 0`;
              else if (row.kind === 'file' && row.inFolder) padding = `2px ${ROW_INSET}px 2px ${FOLDER_CHILD_INSET}px`;
              return (
                <Box
                  key={virtualRow.key}
                  data-index={virtualRow.index}
                  ref={rowVirtualizer.measureElement}
                  {...drop.rowDropProps(row)}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start}px)`,
                    padding,
                  }}
                >
                  {row.kind === 'file' && (
                    <FileItem
                      file={row.file}
                      selected={selectedFile?.path === row.file.path}
                      unread={Boolean(unreadFilePaths[row.file.path])}
                      unreadLabel={unreadLabel}
                      awaiting={awaitingPaths.has(row.file.path)}
                      awaitingLabel={awaitingLabel}
                      isEditing={editingPath === row.file.path}
                      editingText={editingText}
                      setEditingText={setEditingText}
                      selectMode={selection.selectMode}
                      checked={selection.isSelected(row.file.path)}
                      onToggleSelect={selection.toggle}
                      onRowClick={handleRowClick}
                      onOpenMenu={handleOpenMenu}
                      onOpenMenuAt={handleOpenMenuAt}
                      menuOpen={openMenuPath === row.file.path}
                      moreLabel={moreLabel}
                      onDragOut={handleDragOut}
                      onDelete={startDelete}
                      onTogglePin={handleTogglePin}
                      swipeLabels={swipeLabels}
                      onCommitEdit={handleCommitEdit}
                      onCancelEdit={handleCancelEdit}
                      providerIcon={providerIcon(row.file.provider)}
                      detail={rowDetail(row.file, row.time)}
                      registerItemRef={registerItemRef}
                      tabbable={isTabStop(row.file.path)}
                      level={row.inFolder ? 3 : 2}
                    />
                  )}
                  {row.kind === 'section' && (
                    <SectionRow
                      section={row.key}
                      label={t(`sidebar.section.${row.key}`)}
                      collapsed={row.collapsed}
                      empty={row.empty}
                      detail={row.key === 'conversations' ? providerFilter ?? undefined : undefined}
                      actions={sectionActions(row.key)}
                      onToggle={toggleSection}
                      registerItemRef={registerItemRef}
                      tabbable={isTabStop(sectionRowKey(row.key))}
                    />
                  )}
                  {row.kind === 'folder' && (
                    <FolderRow
                      folder={row.folder}
                      label={folderLabel(row.folder.name, t)}
                      count={row.count}
                      expanded={row.expanded}
                      isRenaming={folderState.renaming === row.folder.name}
                      renameText={folderState.renameText}
                      setRenameText={folderState.setRenameText}
                      onCommitRename={folderState.commitRename}
                      onCancelRename={folderState.cancelRename}
                      aiSource={folderState.renaming === row.folder.name ? renamingFolderAi : null}
                      menuOpen={folderState.folderMenu?.folder.name === row.folder.name}
                      moreLabel={moreLabel}
                      dropTarget={drop.overFolder === folderKey(row.folder.name)}
                      onToggle={folderState.toggleFolder}
                      onOpenMenu={folderState.openFolderMenu}
                      onOpenMenuAt={folderState.openFolderMenuAt}
                      registerItemRef={registerItemRef}
                      tabbable={isTabStop(folderRowKey(row.folder.name))}
                    />
                  )}
                  {row.kind === 'knowledge' && (
                    <KnowledgeRow
                      base={row.base}
                      isRenaming={knowledge.renaming === row.base.id}
                      renameText={knowledge.renameText}
                      setRenameText={knowledge.setRenameText}
                      onCommitRename={knowledge.commitRename}
                      onCancelRename={knowledge.cancelRename}
                      menuOpen={knowledge.menu?.base.id === row.base.id}
                      moreLabel={moreLabel}
                      warningFor={knowledge.warningFor}
                      selected={knowledge.openId === row.base.id}
                      onDropFiles={knowledge.importFiles}
                      onOpen={knowledge.open}
                      onOpenMenu={knowledge.openMenu}
                      onOpenMenuAt={knowledge.openMenuAt}
                      registerItemRef={registerItemRef}
                      tabbable={isTabStop(knowledgeRowKey(row.base.id))}
                    />
                  )}
                  {row.kind === 'header' && <GroupHeader variant="sub" label={t(`sidebar.group.${row.key}`)} />}
                </Box>
              );
            })}
          </Box>
        )}
        {files.length === 0 && <EmptyState icon={MessageSquare} label={t('sidebar.empty')} busy={!filesLoaded} />}
        {trash.count > 0 && (
          <Box px={ROW_INSET} pt={6} mt="auto">
            <RecentlyDeletedRow count={trash.count} label={t('trash.title')} onOpen={trash.openDialog} />
          </Box>
        )}
      </Box>

      <BatchExportStrip state={batch.state} onStop={batch.stop} onDismiss={batch.dismiss} t={t} />

      {selection.selectMode && !batch.running && (
        <SidebarSelectionBar
          count={picked.count}
          allSelected={selection.allSelected(selectableIds)}
          onToggleAll={() => selection.toggleAll(selectableIds)}
          onCancel={selection.exit}
          {...selectionProps}
        />
      )}
      <SidebarFoot
        action={{ icon: SquarePen, label: t('chat.new'), onClick: onNewConversation }}
        search={{ label: t('sidebar.search.tooltip'), onClick: onOpenSearch }}
        selecting={selection.selectMode}
      />

      <SelectionContextMenu position={picked.selectionMenu} onClose={picked.closeSelectionMenu} busy={batch.running} {...selectionProps} />

      <FileContextMenu
        menu={contextMenu}
        onClose={closeContextMenu}
        t={t}
        canSelectMultiple={visibleFiles.length >= 2}
        exportBusy={batch.running}
        onEditH1={startEditH1}
        onTogglePin={handleTogglePin}
        onStartSelection={handleStartSelection}
        onDelete={startDelete}
        onExportCards={exportOneCard}
        folders={folders}
        onMoveTo={(file, folder) => { void folderState.moveTo([file.path], folder); }}
        onMoveToNewFolder={(file) => { void folderState.createFolder([file.path]); }}
      />

      <FolderContextMenu
        menu={folderState.folderMenu}
        onClose={folderState.closeFolderMenu}
        onRename={folderState.startRename}
        onDelete={folderState.deleteFolder}
        t={t}
      />

      <KnowledgeContextMenu
        menu={knowledge.menu}
        onClose={knowledge.closeMenu}
        onRename={knowledge.startRename}
        onSync={knowledge.sync}
        onOpenFolder={knowledge.openFolder}
        onRemove={knowledge.remove}
        t={t}
      />

      {dialogs}
    </Stack>
    {resizeHandle}
    </FileDropZone>
  );
});
Sidebar.displayName = 'Sidebar';
