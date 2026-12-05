import { fileApi } from '../api/electronApi';
import { useAppStore } from '../store/appStore';
import { resolveSendTarget } from './sendTarget';

export async function conversationForSend(prompt: string): Promise<string> {
  const state = useAppStore.getState();
  const target = resolveSendTarget({
    selectedFilePath: state.selectedFile?.path ?? '',
    tempChatMode: state.tempChatMode,
  });
  if (target.releaseSelectedFile) state.selectFile(null);
  if (target.conversationPath || state.tempChatMode) return target.conversationPath;
  const started = await fileApi.startConversation(prompt).catch(() => null);
  if (!started) return '';
  const store = useAppStore.getState();
  store.setFiles(started.files);
  if (!store.selectedFile) {
    store.selectFile(started.file);
    store.setFileContent(started.content);
  }
  return started.path;
}
