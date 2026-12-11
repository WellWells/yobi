import type { BrowserWindow } from 'electron';
import { IPC } from '../../shared/types';
import type { AgentConfirmChoice, AgentConfirmPayload, AgentConfirmRequestData } from '../../shared/types';
import { createEntityId } from '../flow/flowPersistence';
import { sendLog } from '../helpers';

export type AgentConfirmAnswer = AgentConfirmChoice | 'unanswered' | 'redirected';

type Pending = (choice: AgentConfirmAnswer, fromRenderer?: boolean) => void;

const pending = new Map<string, Pending>();
const pendingRuns = new Map<string, string>();

const CONFIRM_TIMEOUT_MS = 10 * 60_000;

export function resolveAgentConfirm(id: string, choice: AgentConfirmChoice): void {
  pending.get(id)?.(choice, true);
}

export function redirectAgentConfirms(runId: string): number {
  const ids = [...pendingRuns].filter(([, run]) => run === runId).map(([id]) => id);
  for (const id of ids) pending.get(id)?.('redirected');
  return ids.length;
}

export function cancelAllAgentConfirms(reason: string): void {
  if (pending.size === 0) return;
  sendLog(`🔒 [Agent] ${pending.size} pending confirmation(s) denied — ${reason}`);
  for (const settle of [...pending.values()]) settle('deny');
}

export function askRenderer(
  win: BrowserWindow | null,
  request: AgentConfirmRequestData,
  runId?: string,
): Promise<AgentConfirmAnswer> {
  if (!win || win.isDestroyed()) return Promise.resolve('unanswered');

  const id = createEntityId();
  const payload = { ...request, id, ...(runId ? { runId } : {}) } as AgentConfirmPayload;

  return new Promise<AgentConfirmAnswer>((resolve) => {
    const onClosed = (): void => settle('unanswered');

    let timer: NodeJS.Timeout | undefined;
    function settle(choice: AgentConfirmAnswer, fromRenderer = false): void {
      if (!pending.delete(id)) return;
      pendingRuns.delete(id);
      if (timer) clearTimeout(timer);
      win!.removeListener('closed', onClosed);
      if (!fromRenderer && !win!.isDestroyed()) {
        win!.webContents.send(IPC.AGENT_CONFIRM_DISMISS, id);
      }
      resolve(choice);
    }

    pending.set(id, settle);
    if (runId) pendingRuns.set(id, runId);
    win.once('closed', onClosed);
    timer = setTimeout(() => {
      sendLog('🔒 [Agent] a confirmation went unanswered — not run');
      settle('unanswered');
    }, CONFIRM_TIMEOUT_MS);

    if (win.isMinimized()) win.restore();
    win.show();
    win.webContents.send(IPC.AGENT_CONFIRM_SHOW, payload);
  });
}
