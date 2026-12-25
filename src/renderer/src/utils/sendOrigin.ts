import { movedPathFor } from '../../../shared/conversationMove';
import { useAppStore, type ReturnedSend } from '../store/appStore';
import { subscribeConversationMoves } from '../store/conversationMoves';

export interface SendOrigin {
  path: string;
  temporary: number;
  page: number;
}

export function sendOrigin(): SendOrigin {
  const { selectedFile, tempChatMode, tempChatId, pageId } = useAppStore.getState();
  return { path: selectedFile?.path ?? '', temporary: tempChatMode ? tempChatId : 0, page: pageId };
}

export function conversationOf(from: SendOrigin): string {
  return from.temporary ? '' : from.path;
}

export function sameTempChat(from: SendOrigin): boolean {
  return from.temporary === sendOrigin().temporary;
}

export function isOriginOpen(from: SendOrigin): boolean {
  return (useAppStore.getState().selectedFile?.path ?? '') === from.path;
}

export async function heldFor<T>(from: { path: string }, work: Promise<T>): Promise<T> {
  const stop = subscribeConversationMoves((moves) => { from.path = movedPathFor(moves, from.path) ?? from.path; });
  try {
    return await work;
  } finally {
    stop();
  }
}

export function sendHeld(from: SendOrigin, words: ReturnedSend, send: () => boolean): void {
  if (!sameTempChat(from) || !send()) useAppStore.getState().giveBack(conversationOf(from), { ...words, temporary: from.temporary });
}
