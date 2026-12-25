import { useCallback, useMemo, useState } from 'react';
import { knowledgeApi } from '../../api/electronApi';
import { importIntoKnowledgeBase } from '../../views/knowledge/knowledgeImport';
import { showAppNotice } from '../../hooks/useUiNotifications';
import { useAppStore } from '../../store/appStore';
import { useKnowledgeStore } from '../../store/useKnowledgeStore';
import { useSidebarDrawerStore } from '../../store/sidebarDrawerStore';
import type { KnowledgeSaveError, KnowledgeStatus } from '../../../../shared/knowledgeStatus';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { isWebClient } from '../../utils/webClient';
import type { SidebarKnowledgeBase } from '../../utils/timeGroups';
import type { MenuAnchor } from '../RowMoreButton';
import { addKnowledgeFromFolder } from './knowledgeActions';

type Translate = (key: string) => string;

export interface KnowledgeMenuState extends MenuAnchor {
  base: SidebarKnowledgeBase;
}

function saveErrorNotice(error: KnowledgeSaveError, t: Translate): void {
  showAppNotice({ level: 'error', message: t(`settings.knowledge.error.${error}`) });
}

export function useSidebarKnowledge(t: Translate) {
  const bases = useKnowledgeStore((s) => s.bases);
  const openKnowledge = useAppStore((s) => s.openKnowledge);
  const openId = useAppStore((s) => s.openKnowledgeId);
  const [menu, setMenu] = useState<KnowledgeMenuState | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const rows = useMemo<SidebarKnowledgeBase[]>(() => bases.map(({ id, name }) => ({ id, name })), [bases]);

  const add = useCallback(async (): Promise<void> => {
    const result = await addKnowledgeFromFolder({
      bases: useKnowledgeStore.getState().bases,
      pickFolder: knowledgeApi.pickFolder,
      save: async (request) => {
        const saved = await knowledgeApi.save(request);
        if ('bases' in saved) useKnowledgeStore.getState().setBases(saved.bases);
        return saved;
      },
    }).catch((): null => null);
    if (!result) {
      saveErrorNotice('folder', t);
      return;
    }
    if (result.kind === 'cancelled') return;
    if (result.kind === 'error') {
      saveErrorNotice(result.error, t);
      return;
    }
    openKnowledge(result.id);
  }, [openKnowledge, t]);

  const open = useCallback((base: SidebarKnowledgeBase) => {
    openKnowledge(base.id);
    useSidebarDrawerStore.getState().close();
  }, [openKnowledge]);

  const importFiles = useCallback((base: SidebarKnowledgeBase, dropped: File[]) => {
    void importIntoKnowledgeBase(base.id, dropped, t);
  }, [t]);

  const openMenu = useCallback((e: React.MouseEvent<HTMLElement>, base: SidebarKnowledgeBase) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, base });
  }, []);
  const openMenuAt = useCallback((base: SidebarKnowledgeBase, at: MenuAnchor) => {
    setMenu((current) => (current?.base.id === base.id ? null : { ...at, base }));
  }, []);
  const closeMenu = useCallback(() => setMenu(null), []);

  const startRename = useCallback((base: SidebarKnowledgeBase) => {
    if (isWebClient()) return;
    setMenu(null);
    setRenameText(base.name);
    setRenaming(base.id);
  }, []);
  const cancelRename = useCallback(() => setRenaming(null), []);
  const commitRename = useCallback(() => {
    const id = renaming;
    setRenaming(null);
    const kb = useKnowledgeStore.getState().bases.find((entry) => entry.id === id);
    const name = renameText.trim();
    if (!kb || !name || name === kb.name) return;
    void knowledgeApi.save({ id: kb.id, name, folder: kb.folder, aliases: kb.aliases }).then((saved) => {
      if ('bases' in saved) useKnowledgeStore.getState().setBases(saved.bases);
      else saveErrorNotice(saved.error, t);
    });
  }, [renaming, renameText, t]);

  const sync = useCallback((base: SidebarKnowledgeBase) => { void knowledgeApi.sync(base.id); }, []);
  const openFolder = useCallback((base: SidebarKnowledgeBase) => {
    void knowledgeApi.openFolder(base.id).then((opened) => {
      if (!opened) showAppNotice({ level: 'error', message: t('settings.knowledge.status.folderMissing') });
    });
  }, [t]);
  const remove = useCallback((base: SidebarKnowledgeBase) => {
    void knowledgeApi.remove(base.id).then((left) => useKnowledgeStore.getState().setBases(left));
  }, []);

  const warningFor = useCallback((status: KnowledgeStatus | undefined): string | null => {
    if (!status) return null;
    if (status.folderMissing) return t('settings.knowledge.status.folderMissing');
    if (status.failed > 0) return fillTemplate(t('settings.knowledge.status.unreadable'), { count: status.failed });
    return null;
  }, [t]);

  return {
    rows, openId, add, open, importFiles, menu, openMenu, openMenuAt, closeMenu,
    renaming, renameText, setRenameText, startRename, cancelRename, commitRename,
    sync, openFolder, remove, warningFor,
  };
}
