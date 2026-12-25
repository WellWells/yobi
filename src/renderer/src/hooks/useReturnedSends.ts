import { useEffect } from 'react';
import type { RefObject } from 'react';
import type { PromptInputAreaHandle } from '../components/chat/PromptInputArea';
import { NEW_CONVERSATION_KEY, useAppStore, type ReturnedSend } from '../store/appStore';

export function useReturnedSends(
  composer: RefObject<PromptInputAreaHandle | null>,
  restoreFiles: (paths: readonly string[]) => string[],
  room: number,
): void {
  const path = useAppStore((s) => s.selectedFile?.path ?? NEW_CONVERSATION_KEY);
  const waiting = useAppStore((s) => s.returnedSends[path]);
  useEffect(() => {
    if (!waiting || (room === 0 && waiting.every(({ text }) => !text))) return;
    const { takeReturnedSends, giveBack } = useAppStore.getState();
    const left: ReturnedSend[] = [];
    for (const { text, files, temporary } of takeReturnedSends(path)) {
      if (text) composer.current?.restoreDraft(text);
      if (files.length > 0) left.push({ text: '', files: restoreFiles(files), temporary });
    }
    left.forEach((one) => giveBack(path, one));
  }, [composer, path, restoreFiles, room, waiting]);
}
