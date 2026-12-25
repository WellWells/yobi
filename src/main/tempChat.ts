import { IPC } from '../shared/types';
import type { TempChatResult } from '../shared/types';
import { appendTurn, parseConversationDoc, writeThreadMeta } from '../shared/conversationDoc';
import type { ConversationDoc, MapPlaceRef, TurnMeta } from '../shared/conversationDoc';
import { conversationAliases } from './chat/conversationStore';
import { getLangCache, t } from './i18n';
import { isMainWindowAlive, sendLog, sendToRenderer } from './helpers';
import { closeTempChat, currentTempChat, openNewTempChat, openTempChat, wasReplaced } from './tempChatScope';
import { currentWebCaller } from './webClient/webCaller';

function tell(channel: string, arg: unknown): void {
  const web = currentWebCaller();
  if (web) web.send(channel, [arg]);
  else sendToRenderer(channel, arg);
}

export function isTempChatMode(): boolean {
  return currentTempChat() !== null;
}

export function setTempChatMode(enabled: boolean): void {
  if ((openTempChat() !== null) === enabled) return;
  if (enabled) openNewTempChat();
  else closeTempChat();
  sendLog(enabled
    ? '👻 Temporary chat mode enabled — replies will not be saved'
    : '👻 Temporary chat mode disabled');
  tell(IPC.TEMP_CHAT_MODE_CHANGED, enabled);
}

export function toggleTempChatMode(): void {
  setTempChatMode(openTempChat() === null);
}

export async function getTempChatConversation(): Promise<ConversationDoc | null> {
  const raw = currentTempChat()?.raw;
  return raw ? parseConversationDoc(raw, await conversationAliases()) : null;
}

function turnLabels(): { prompt: string; response: string } {
  const strings = getLangCache();
  const pick = (key: string, fallback: string): string => {
    const value = t(strings, key);
    return value && value !== key ? value : fallback;
  };
  return { prompt: pick('md.prompt', 'Prompt'), response: pick('md.response', 'Response') };
}

export function deliverTempChatResult(payload: TempChatResult & {
  turn?: { prompt: string; response: string; meta: TurnMeta };
  map?: MapPlaceRef;
}): void {
  const asked = currentTempChat();
  if (wasReplaced(asked)) {
    sendLog('👻 An answer was dropped: its temporary chat was closed and another opened since');
    return;
  }
  const chat = asked !== null && asked === openTempChat() ? asked : { raw: '', pending: null };
  chat.raw = chat.raw && payload.turn
    ? appendTurn(chat.raw, payload.turn, turnLabels())
    : payload.content;
  if (payload.map) chat.raw = writeThreadMeta(chat.raw, { v: 1, map: payload.map });

  const result: TempChatResult = { content: chat.raw };
  if (currentWebCaller() || isMainWindowAlive()) tell(IPC.TEMP_CHAT_RESULT, result);
  else chat.pending = result;
}

export function flushPendingTempChatResult(): void {
  const chat = openTempChat();
  if (!chat || (!currentWebCaller() && !isMainWindowAlive())) return;
  if (chat.pending) tell(IPC.TEMP_CHAT_RESULT, chat.pending);
  else if (chat.raw) {
    const again: TempChatResult = { content: chat.raw, again: true };
    const web = currentWebCaller();
    if (web) web.toPage?.(IPC.TEMP_CHAT_RESULT, [again]);
    else sendToRenderer(IPC.TEMP_CHAT_RESULT, again);
  }
  chat.pending = null;
}
