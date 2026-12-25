import { ipcMain } from 'electron';
import { IPC } from '../../shared/types';
import { loadWidget } from '../widgets/loadWidget';

export function registerWidgetHandlers(): void {
  ipcMain.handle(IPC.WIDGET_READ, (_event, query: unknown) => loadWidget(query));
}
