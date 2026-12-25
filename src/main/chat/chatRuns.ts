import { IPC } from '../../shared/types';
import type { ChatTurnEvent } from '../../shared/types';
import type { ChatRun } from '../../shared/chatRuns';
import { sendToRenderer } from '../helpers';
import { currentWebCaller } from '../webClient/webCaller';

interface Going extends ChatRun {
  keyId?: string;
}

const going = new Map<string, Going>();

function changed(): void {
  sendToRenderer(IPC.CHAT_RUNS, chatRuns());
}

export function chatRuns(): ChatRun[] {
  return [...going.values()].map(({ keyId: _keyId, ...run }) => run);
}

export function chatRunsOf(keyId: string): ChatRun[] {
  return [...going.values()].filter((run) => run.keyId === keyId);
}

export function mayWriteToRun(id: string): boolean {
  return currentWebCaller() === undefined || going.get(id)?.keyId !== undefined;
}

export function beginChatRun(run: Omit<ChatRun, 'beganAt'>): () => void {
  if (!run.id) return () => undefined;
  const keyId = currentWebCaller()?.keyId;
  const entry: Going = { ...run, beganAt: Date.now(), ...(keyId ? { keyId } : {}) };
  going.set(run.id, entry);
  changed();
  return () => {
    if (going.get(run.id) !== entry) return;
    going.delete(run.id);
    changed();
  };
}

export function sendChatTurn(event: ChatTurnEvent): void {
  sendToRenderer(IPC.CHAT_TURN, event);
  if (going.delete(event.sendId)) changed();
}
