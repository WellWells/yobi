import { startTransition, useEffect } from 'react';
import { useAppStore } from '../store/appStore';
import { conversationHistoryApi, fileApi, ipcEvents } from '../api/electronApi';
import { shouldKeepBeforeReload } from '../../../shared/conversationHistory';

export async function reloadOpenConversation(): Promise<void> {
  const path = useAppStore.getState().selectedFile?.path;
  if (!path || useAppStore.getState().pendingTurns[path]?.length) return;
  const latest = await fileApi.getContent(path);
  const store = useAppStore.getState();
  if (latest === null || store.selectedFile?.path !== path || latest === store.fileContent) return;
  if (store.pendingTurns[path]?.length) return;
  const files = await fileApi.getList();
  const current = useAppStore.getState();
  current.setFiles(files);
  const file = files.find((candidate) => candidate.path === path);
  if (!file || current.selectedFile?.path !== path) return;
  const previous = current.fileContent;
  if (previous && shouldKeepBeforeReload(previous, latest)) {
    void conversationHistoryApi.keepBeforeReload(path, previous).catch(() => false);
  }
  current.selectFile(file);
  startTransition(() => useAppStore.getState().setFileContent(latest));
}

export async function refreshAfterOutputChange(): Promise<void> {
  const files = await fileApi.getList();
  useAppStore.getState().setFiles(files, { markUnread: true });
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
