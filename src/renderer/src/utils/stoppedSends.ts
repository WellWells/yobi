import type { PendingTurn } from '../store/appStore';

export type StopTarget =
  | { kind: 'shell'; sendId: string }
  | { kind: 'agent'; sendId: string; runId: string }
  | { kind: 'command'; sendId: string }
  | { kind: 'chat'; sendId: string };

export function stopTargetFor(turn: PendingTurn | undefined): StopTarget | null {
  if (!turn) return null;
  const { sendId } = turn;
  if (turn.shell?.running) return { kind: 'shell', sendId };
  if (turn.runId) return { kind: 'agent', sendId, runId: turn.runId };
  if (turn.command) return { kind: 'command', sendId };
  return { kind: 'chat', sendId };
}

const stopped = new Set<string>();
let onPromptBack: ((prompt: string) => void) | null = null;

export function markSendStopped(sendId: string): void {
  stopped.add(sendId);
}

export function consumeSendStopped(sendId: string): boolean {
  return stopped.delete(sendId);
}

export function draftWithReturned(draft: string, text: string): string {
  return draft.trim() ? `${text}\n\n${draft}` : text;
}

export function onStoppedPrompt(listener: (prompt: string) => void): () => void {
  onPromptBack = listener;
  return () => {
    if (onPromptBack === listener) onPromptBack = null;
  };
}

export function giveBackStoppedPrompt(prompt: string): void {
  if (prompt.trim()) onPromptBack?.(prompt);
}
