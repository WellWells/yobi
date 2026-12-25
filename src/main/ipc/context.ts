import { dialog } from 'electron';
import type {
  BrowserWindow,
  OpenDialogOptions,
  OpenDialogReturnValue,
  SaveDialogOptions,
  SaveDialogReturnValue,
} from 'electron';
import type { SettingsSnapshot } from '../../shared/types';
import { config } from '../config';
import { isInsideOutputDir } from '../outputPaths';
import { currentWebCaller } from '../webClient/webCaller';
import type { QueueManager } from '../queueManager';
import type { TelegramRuntime } from '../telegram';
import type { LineRuntime } from '../line';
import type { FlowManager } from '../flow';
import type { SocketBotRuntimes } from '../bootstrap/socketBotSetup';
import type { ApiRuntime } from '../yobiApi/apiRuntime';

export interface IpcContext {
  queue: QueueManager;
  telegramRuntime: TelegramRuntime;
  lineRuntime: LineRuntime;
  socketBots: SocketBotRuntimes;
  yobiApiRuntime: ApiRuntime;
  getMainWin: () => BrowserWindow | null;
  bindHotkey: () => boolean;
  bindQuickExportHotkey: () => boolean;
  bindRegionHotkey: () => boolean;
  checkForUpdates: () => Promise<boolean>;
  installUpdate: () => boolean;
  onTraySettingsChanged?: () => void;
  onTrayMenuRebuild?: () => void;
  onHideToTray?: () => void;
  onQuitApp?: () => void;
  flowManager?: FlowManager;
}

export function buildSettingsSnapshot(): SettingsSnapshot {
  return {
    hotkey: config.hotkey,
    regionHotkey: config.regionHotkey,
    shortcuts: config.shortcuts,
    locale: config.locale,
    theme: config.theme,
    syncSystemLanguageToModel: config.syncSystemLanguageToModel,
    notifyOnComplete: config.notifyOnComplete,
    notifyEvents: config.notifyEvents,
    metricsEnabled: config.metricsEnabled,
    oneShotTemporaryChat: config.oneShotTemporaryChat,
    providerFallback: config.providerFallback,
    promptPreferences: config.promptPreferences,
    linkAnalysis: config.linkAnalysis,
    youtubePrompt: config.youtubePrompt,
    storyStyle: config.storyStyle,
    responseTimeout: config.responseTimeout,
    closeToTray: config.closeToTray,
    launchAtStartup: config.launchAtStartup,
  };
}

export function isAllowedFilePath(filePath: string): Promise<boolean> {
  return isInsideOutputDir(filePath);
}

export async function showSaveDialogForWin(
  win: BrowserWindow | null,
  opts: SaveDialogOptions,
): Promise<SaveDialogReturnValue> {
  const web = currentWebCaller();
  if (web) return { canceled: false, filePath: await web.saveAs(opts.defaultPath ?? '') };
  return win && !win.isDestroyed() ? dialog.showSaveDialog(win, opts) : dialog.showSaveDialog(opts);
}

export async function showOpenDialogForWin(
  win: BrowserWindow | null,
  opts: OpenDialogOptions,
): Promise<OpenDialogReturnValue> {
  if (currentWebCaller()) return { canceled: true, filePaths: [] };
  return win && !win.isDestroyed() ? dialog.showOpenDialog(win, opts) : dialog.showOpenDialog(opts);
}
