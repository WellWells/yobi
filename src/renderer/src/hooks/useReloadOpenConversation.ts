import { startTransition, useEffect } from 'react';
import { useAppStore } from '../store/appStore';
import { conversationHistoryApi, fileApi, ipcEvents } from '../api/electronApi';
import { shouldKeepBeforeReload } from '../../../shared/conversationHistory';
import { beginRead, isCurrentRead, showText } from './openConversationFile';

export async function reloadOpenConversation(): Promise<void> {
  const path = useAppStore.getState().selectedFile?.path;
  if (!path) return;
  const read = beginRead();
  const wanted = (): boolean => isCurrentRead(path, read) && !useAppStore.getState().pendingTurns[path]?.length;
  if (!wanted()) return;
  const latest = await fileApi.getContent(path).catch(() => null);
  if (latest === null || latest === useAppStore.getState().fileContent || !wanted()) return;
  const files = await fileApi.getList().catch(() => null);
  if (!files) return;
  useAppStore.getState().setFiles(files);
  const file = files.find((candidate) => candidate.path === path);
  if (!file || !wanted()) return;
  const previous = useAppStore.getState().fileContent;
  if (previous && shouldKeepBeforeReload(previous, latest)) {
    void conversationHistoryApi.keepBeforeReload(path, previous).catch(() => false);
  }
  useAppStore.getState().selectFile(file);
  startTransition(() => showText(path, latest, read));
}

export async function refreshAfterOutputChange(): Promise<void> {
  const files = await fileApi.getList().catch(() => null);
  if (files) useAppStore.getState().setFiles(files, { markUnread: true });
  await reloadOpenConversation();
}

export function useReloadOpenConversation(): void {
  useEffect(() => {
    const onFocus = () => { void reloadOpenConversation(); };
    window.addEventListener('focus', onFocus);
    const unsubscribe = ipcEvents.onOutputFilesChanged(() => { void refreshAfterOutputChange(); });
    return () => {
      window.removeEventListener('focus', onFocus);
      unsubscribe();
    };
  }, []);
}
