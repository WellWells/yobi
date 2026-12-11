import type { BrowserWindow } from 'electron';
import { clickStopGeneration } from '../providers/stopGeneration';
import { workerWindowUnavailable } from '../workerWindowError';
import { LaneWaitAborted, llmLane } from './lanes';
import { FlowAbortError } from './runtime';

export async function workerTurn<T>(
  providerUrl: string,
  signal: AbortSignal | undefined,
  openWorker: () => Promise<BrowserWindow | null | undefined>,
  send: (win: BrowserWindow) => Promise<T>,
): Promise<T> {
  try {
    return await llmLane.runExclusive(async () => {
      if (signal?.aborted) throw new FlowAbortError();
      const win = await openWorker();
      if (!win || win.isDestroyed()) throw workerWindowUnavailable();
      if (signal?.aborted) throw new FlowAbortError();
      const stopPage = (): void => {
        if (!win.isDestroyed()) void clickStopGeneration(win.webContents, providerUrl);
      };
      signal?.addEventListener('abort', stopPage, { once: true });
      let sent: T;
      try {
        sent = await send(win);
      } finally {
        signal?.removeEventListener('abort', stopPage);
      }
      if (signal?.aborted) throw new FlowAbortError();
      return sent;
    }, signal);
  } catch (err) {
    if (err instanceof LaneWaitAborted || signal?.aborted) throw new FlowAbortError();
    throw err;
  }
}
