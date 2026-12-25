import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Flex, Group, Loader, Stack, Text } from '@mantine/core';
import { useElementSize } from '@mantine/hooks';
import { Library } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { knowledgeApi } from '../../api/electronApi';
import { AppButton } from '../../components/AppButton';
import { BottomSheet } from '../../components/BottomSheet';
import { PanelToolbar } from '../../components/PanelToolbar';
import { StatusLine } from '../../components/StatusLine';
import { useHandheld } from '../../hooks/useHandheld';
import { useAppStore } from '../../store/appStore';
import { useCitedFileStore } from '../../store/citedFileStore';
import type { CitedFile } from '../../store/citedFileStore';
import { useI18nStore } from '../../store/i18nStore';
import { useKnowledgeStore } from '../../store/useKnowledgeStore';
import type { KnowledgeFile } from '../../../../shared/knowledgeStatus';
import { loadListLayout, panelInRoom, saveListLayout } from './knowledgeColumns';
import { KnowledgeFileViews } from './KnowledgeFileDetail';
import type { KnowledgeFileViewsProps } from './KnowledgeFileDetail';
import { KB_PANEL_INSET, KnowledgeFilePanel, underPanel } from './KnowledgeFilePanel';
import { KnowledgeFileSheetBody, SheetFileName, sheetTitle } from './KnowledgeFileSheet';
import { useKnowledgeFiles } from './useKnowledgeFiles';

interface CitedFileData {
  file: KnowledgeFile | null | undefined;
  retry?: () => void;
  views: Pick<KnowledgeFileViewsProps, 'kbId' | 'analysis' | 'onAnalyze' | 'onClear'>;
}

function useCitedFileData({ kbId, rel }: CitedFile): CitedFileData {
  const { files, loaded, failed, analysis, reload } = useKnowledgeFiles(kbId, rel);
  const onAnalyze = useCallback((rels: string[], model: string) => { void knowledgeApi.analyze(kbId, rels, model); }, [kbId]);
  const onClear = useCallback((rels: string[]) => { void knowledgeApi.clearAi(kbId, rels).then(reload); }, [kbId, reload]);
  const found = files.find((file) => file.path === rel);
  return {
    file: found ?? (loaded ? null : undefined),
    ...(failed ? { retry: reload } : {}),
    views: { kbId, analysis: analysis[rel], onAnalyze, onClear },
  };
}

const NoFile: React.FC<{ missing: boolean; retry: (() => void) | undefined; t: (key: string) => string }> = ({ missing, retry, t }) => {
  if (!missing && !retry) return <Loader size="sm" />;
  return (
    <Stack gap={8} align="flex-start">
      <StatusLine tone="warning">{t(missing ? 'kb.cited.missing' : 'kb.cited.failed')}</StatusLine>
      {!missing && <AppButton size="compact-sm" variant="default" onClick={retry}>{t('kb.cited.retry')}</AppButton>}
    </Stack>
  );
};

interface CitedFilePanelProps {
  cited: CitedFile;
  room: number;
}

const CitedFilePanel: React.FC<CitedFilePanelProps> = ({ cited, room }) => {
  const { kbId, rel } = cited;
  const t = useI18nStore((s) => s.t);
  const base = useKnowledgeStore((s) => s.bases.find((kb) => kb.id === kbId)?.name);
  const dismiss = useCitedFileStore((s) => s.dismiss);
  const { file, views, retry } = useCitedFileData(cited);
  const [wanted, setWanted] = useState(() => loadListLayout().panel);
  const { width, covers } = panelInRoom(room, wanted);
  const resize = useCallback((dragged: number, done: boolean) => {
    const next = panelInRoom(room, dragged).width;
    setWanted(next);
    if (done) saveListLayout({ ...loadListLayout(), panel: next });
  }, [room]);

  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, [cited]);
  const found = Boolean(file);
  useEffect(() => {
    if (found && document.activeElement === document.body) ref.current?.focus({ preventScroll: true });
  }, [found]);

  return (
    <KnowledgeFilePanel
      rel={rel}
      width={width}
      covers={covers}
      onResize={resize}
      {...(file ? { onOpenFile: () => { void knowledgeApi.openFile(kbId, rel); } } : {})}
      onClose={dismiss}
      panelRef={ref}
      top={(
        <PanelToolbar px={14} withBottomBorder={false}>
          <Group gap={6} wrap="nowrap" miw={0}>
            <Library size={14} color="var(--text-muted)" style={{ flexShrink: 0 }} />
            <Text fz="var(--font-size-sm)" c="var(--text-muted)" truncate="end">{base ?? ''}</Text>
          </Group>
        </PanelToolbar>
      )}
      t={t}
    >
      {file
        ? <KnowledgeFileViews {...views} file={file} width={width - KB_PANEL_INSET} t={t} />
        : <Stack px={14}><NoFile missing={file === null} retry={retry} t={t} /></Stack>}
    </KnowledgeFilePanel>
  );
};

const CitedFileSheetBody: React.FC<{ cited: CitedFile }> = ({ cited }) => {
  const t = useI18nStore((s) => s.t);
  const locale = useI18nStore((s) => s.locale);
  const { file, views, retry } = useCitedFileData(cited);
  if (file) return <KnowledgeFileSheetBody {...views} file={file} locale={locale} t={t} />;
  return (
    <Stack gap="md">
      <SheetFileName rel={cited.rel} />
      <NoFile missing={file === null} retry={retry} t={t} />
    </Stack>
  );
};

const CitedFileSheet: React.FC<{ cited: CitedFile | null }> = ({ cited }) => {
  const t = useI18nStore((s) => s.t);
  const clear = useCitedFileStore((s) => s.clear);
  const [last, setLast] = useState(cited);
  useEffect(() => { if (cited) setLast(cited); }, [cited]);
  const shown = cited ?? last;
  return (
    <BottomSheet tall opened={cited !== null} onClose={clear} title={sheetTitle(shown?.rel, t)}>
      {shown && <CitedFileSheetBody key={`${shown.kbId}/${shown.rel}`} cited={shown} />}
    </BottomSheet>
  );
};

function useClearOnLeaving(): void {
  const page = useAppStore(useShallow((s) => ({ path: s.selectedFile?.path ?? null, kbId: s.openKnowledgeId, temp: s.tempChatMode })));
  const clear = useCitedFileStore((s) => s.clear);
  const before = useRef(page);
  useEffect(() => {
    if (before.current !== page) clear();
    before.current = page;
  }, [page, clear]);
}

export const CitedFileArea: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const cited = useCitedFileStore((s) => s.cited);
  const handheld = useHandheld();
  const { ref, width: room } = useElementSize();
  useClearOnLeaving();
  const beside = cited !== null && !handheld;
  return (
    <Flex ref={ref} flex={1} miw={0} mih={0} pos="relative">
      <Flex direction="column" flex={1} miw={0} mih={0} {...underPanel(beside && panelInRoom(room, 0).covers)}>
        {children}
      </Flex>
      {beside && <CitedFilePanel key={`${cited.kbId}/${cited.rel}`} cited={cited} room={room} />}
      {handheld && <CitedFileSheet cited={cited} />}
    </Flex>
  );
};
