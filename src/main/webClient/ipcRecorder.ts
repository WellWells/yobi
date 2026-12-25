import type { IpcMain } from 'electron';

export type IpcHandler = (event: unknown, ...args: unknown[]) => unknown;

const recorded = new Map<string, IpcHandler>();

export function recordIpcHandlers(ipcMain: IpcMain, register: () => void): void {
  const { handle, on } = ipcMain;
  const noting = <T extends typeof handle | typeof on>(real: T): T => ((channel: string, handler: IpcHandler) => {
    recorded.set(channel, handler);
    return (real as (channel: string, handler: IpcHandler) => unknown).call(ipcMain, channel, handler);
  }) as unknown as T;
  ipcMain.handle = noting(handle);
  ipcMain.on = noting(on);
  try {
    register();
  } finally {
    ipcMain.handle = handle;
    ipcMain.on = on;
  }
}

export function recordedHandler(channel: string): IpcHandler | undefined {
  return recorded.get(channel);
}
