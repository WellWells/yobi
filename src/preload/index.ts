import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { SHOWS_UNTRIED } from '../shared/untried';
import { createElectronApi } from './api';

export type { ElectronAPI } from './api';

contextBridge.exposeInMainWorld('electronAPI', createElectronApi(
  ipcRenderer,
  (file) => webUtils.getPathForFile(file),
  process.argv.includes(SHOWS_UNTRIED),
));
