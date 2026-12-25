import { fileApi } from '../api/electronApi';
import { useAppStore } from '../store/appStore';
import { isOriginOpen, sendOrigin, type SendOrigin } from '../utils/sendOrigin';
import { showText } from './openConversationFile';
import { resolveSendTarget } from './sendTarget';
import { writeNewChatChoices } from './useConversationConnectors';

export async function conversationForSend(prompt: string, from: SendOrigin = sendOrigin()): Promise<string> {
  const target = resolveSendTarget({ selectedFilePath: from.path, tempChatMode: from.temporary !== 0 });
  if (target.releaseSelectedFile && isOriginOpen(from)) useAppStore.getState().selectFile(null);
  if (target.conversationPath || from.temporary) return target.conversationPath;
  const started = await fileApi.startConversation(prompt).catch(() => null);
  if (!started) return '';
  const store = useAppStore.getState();
  store.setFiles(started.files);
  if (store.pageId === from.page) {
    store.selectFile(started.file, true);
    showText(started.file.path, started.content);
  } else {
    writeNewChatChoices(from.page, started.path);
  }
  return started.path;
}
