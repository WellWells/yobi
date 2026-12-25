{
  const _ew = process.emitWarning.bind(process);
  process.emitWarning = (warning: string | Error, ...args: unknown[]) => {
    const opts = args[0];
    if (opts && typeof opts === 'object' && (opts as Record<string, unknown>).code === 'DEP0169') return;
    (_ew as (w: string | Error, ...a: unknown[]) => void)(warning, ...args);
  };
}

ignoreBrokenStdio();

process.on('unhandledRejection', (reason: unknown) => {
  if (
    reason instanceof Error &&
    (reason.name === 'AbortError' || reason.message === 'The operation was aborted.')
  ) {
    console.warn('[process] unhandledRejection suppressed (AbortError):', reason.message);
    return;
  }
  console.error('[process] unhandledRejection:', reason);
});

process.on('uncaughtException', (err: Error) => {
  console.error('[process] uncaughtException:', err);
});

import { app, powerSaveBlocker, session, shell } from 'electron';
import { ignoreBrokenStdio } from './stdioGuard';
import { unregisterAll } from './hotkey';
import { config, initSensitiveConfig } from './config';
import { QueueManager } from './queueManager';
import type { Task } from '../shared/types';
import { sendLog, setMainWindow } from './helpers';
import { reportStoreRecoveries } from './bootstrap/storeRecovery';
import { flushLogFileSync, initLogFile } from './logFile';
import {
  createMainWindow,
  getMainWin,
  setAppLinkOpener,
  setAppQuitting,
} from './windows';
import { LYRICS_VIEWER_PARTITION, lyricsViewerQuery, YOUTUBE_MUSIC_ORIGIN } from './lyrics/lyricsLinks';
import { CLEAN_UA, userAgentForUrl } from './userAgent';
import { registerWorkerClientHints } from './clientHints';
import { systemAcceptLanguages } from './chromeIdentity';
import { SITE_PARTITIONS } from './siteAccounts';
import { READER_PARTITIONS } from './sitePage';
import { X_READER_PARTITION } from './xReaderPartition';
import { WORKER_PARTITION } from './workerPartition';
import { handleTurnMediaScheme, registerTurnMediaScheme } from './turnMediaProtocol';
import { installPageRequestFilters } from './requestFilter';
import { refusePageReaderDownloads } from './downloadGuard';
import { blockNetworkShares, refusePagePermissions } from './pagePermissions';
import { setupIpcHandlers } from './ipc';
import { startModelCatalogRefresh } from './modelCatalogRefresh';
import { startDownloadsSweep } from './downloadsCache';
import { startTrashSweep } from './conversationTrash';
import { broadcastTrashChanged } from './ipc/conversationTrash';
import { startRestorePointSweep } from './backup';
import { broadcastRestorePoints } from './ipc/backup';
import { fileBotConversationsOnce } from './conversationFolderMigration';
import { cleanupYtdlJobs, migrateLegacyToolFolders, startYtdlUpdateSchedule, stopYtdlUpdateSchedule } from './youtubeDownload';
import { startManagedToolUpdates, stopManagedToolUpdates } from './managedTools';
import { closeAllBrowsers } from './externalBrowser/browserProcess';
import { startPerplexityVisitorWipe } from './providers/perplexityVisitor';
import { refreshGeminiSignIn, setGeminiCookieReader } from './providers/geminiSignInState';
import { getAccountStatus } from './providers/authStatus';
import { startOutputFileWatch } from './outputWatcher';
import { classifyFailure, flushMetrics, recordTaskOutcome } from './metrics';
import { flushFlowMetrics } from './flowMetrics';
import { notifyQueueLevelFailure, processTask } from './taskProcessor';
import { bindHotkey as bindHotkeyImpl, bindQuickExportHotkey, bindRegionHotkey, bindRegionHotkeyAtLaunch } from './hotkeyBinding';
import { loadFlowsFromDisk } from './flow/flowPersistence';
import type { FlowManager } from './flow';
import { checkForUpdates, installUpdate } from './updater';
import { getAppVersion } from './appVersion';
import { destroyTray, isTrayCreated } from './tray';
import { applyPendingFactoryReset } from './factoryReset';
import { setupPlatformIcons, loadInitialLanguages, setupWindows } from './bootstrap/appSetup';
import { setupTrayAndCloseBehavior, buildTrayIpcCallbacks } from './bootstrap/traySetup';
import { setupAppMenu } from './bootstrap/appMenuSetup';
import { initFlowManager, broadcastMergedQueueState, yobiControlHostFor } from './bootstrap/flowSetup';
import { setYobiControlHost } from './yobiControl/yobiControlHost';
import { createTelegramRuntime } from './bootstrap/telegramSetup';
import { handleDiscardedTask, keepQueuedQuestions } from './taskReporting';
import { holdQuitForUnansweredSends, keepQuestionAtQuit } from './chat/unansweredAtQuit';
import { createLineRuntime } from './bootstrap/lineSetup';
import { createSocketBotRuntimes } from './bootstrap/socketBotSetup';
import { createYobiApiRuntime } from './bootstrap/yobiApiSetup';
import { startLineFollows } from './line/lineFollows';
import { initMcp } from './bootstrap/mcpSetup';
import { applyChatTargetDefault } from './bootstrap/chatTargetSetup';
import { holdQuitForSecretWrites, initSecretHealthBridge, probeStoredSecrets, reportSecretHealth } from './bootstrap/secretHealthSetup';

app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
if (process.platform === 'win32') {
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
}

const DEV_CDP_PORT = '9981';

if (app.isPackaged) {
  app.commandLine.removeSwitch('remote-debugging-port');
  app.commandLine.removeSwitch('remote-debugging-pipe');
} else {
  app.commandLine.appendSwitch('remote-debugging-port', process.env['YOBI_CDP_PORT'] || DEV_CDP_PORT);
}
app.userAgentFallback = CLEAN_UA;

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!app.isReady()) return;

    let mainWin = getMainWin();

    if (!mainWin || mainWin.isDestroyed()) {
      createMainWindow();
      setMainWindow(getMainWin());
      mainWin = getMainWin();
    }

    if (!mainWin) return;
    if (mainWin.isMinimized()) mainWin.restore();
    if (!mainWin.isVisible()) mainWin.show();
    mainWin.focus();
  });
}

let powerSaveBlockerId: number | null = null;

let flowManager: FlowManager | null = null;
let stopOutputFileWatch: (() => void) | null = null;
let stopLineFollows: (() => Promise<void>) | null = null;

const queue = new QueueManager(
  async (task: Task) => {
    await processTask(task, { telegramRuntime, lineRuntime });
  },
  (task, err) => {
    recordTaskOutcome('chat', classifyFailure(err instanceof Error ? err.message : String(err)), task);
    void notifyQueueLevelFailure(task, err, { telegramRuntime, lineRuntime });
  },
);

const bindHotkey = (): boolean => bindHotkeyImpl({ queue });

queue.onUpdate(() => {
  broadcastMergedQueueState(queue, flowManager);
});

queue.onDiscard(handleDiscardedTask);
keepQuestionAtQuit((reason) => keepQueuedQuestions(queue.inFlight(), reason));

const telegramRuntime = createTelegramRuntime({
  queue,
  getFlowManager: () => flowManager,
});

const lineRuntime = createLineRuntime({
  getFlowManager: () => flowManager,
});

const yobiApiRuntime = createYobiApiRuntime({
  getFlowManager: () => flowManager,
});

const socketBots = createSocketBotRuntimes({
  getFlowManager: () => flowManager,
});

registerTurnMediaScheme();

app.whenReady().then(async () => {
  app.setAppUserModelId('com.wellstsai.yobi');
  handleTurnMediaScheme();
  powerSaveBlockerId = powerSaveBlocker.start('prevent-app-suspension');

  initLogFile();
  sendLog(`🚀 Yobi ${getAppVersion()} starting (${process.platform}, electron ${process.versions.electron})`);

  await applyPendingFactoryReset();

  session.fromPartition(WORKER_PARTITION).setUserAgent(CLEAN_UA);
  setGeminiCookieReader(() => getAccountStatus('gemini'));
  void refreshGeminiSignIn();
  session.fromPartition('persist:url-parser').setUserAgent(CLEAN_UA);
  session.fromPartition('persist:browser-flow').setUserAgent(CLEAN_UA);
  session.fromPartition('persist:youtube').setUserAgent(userAgentForUrl('https://www.youtube.com/'));
  session.fromPartition('persist:gmaps').setUserAgent(userAgentForUrl('https://www.google.com/maps'));
  session.fromPartition(LYRICS_VIEWER_PARTITION).setUserAgent(userAgentForUrl(YOUTUBE_MUSIC_ORIGIN));
  setAppLinkOpener((url) => {
    const query = lyricsViewerQuery(url);
    if (!query) return false;
    void import('./lyrics/lyricsViewer').then(({ openLyricsViewer }) => openLyricsViewer(query)).catch(() => shell.openExternal(url));
    return true;
  });
  const siteLanguages = systemAcceptLanguages();
  const sitePartitions = [...new Set([...SITE_PARTITIONS, ...READER_PARTITIONS, X_READER_PARTITION])];
  for (const partition of sitePartitions) session.fromPartition(partition).setUserAgent(CLEAN_UA, siteLanguages);

  installPageRequestFilters((partition) => session.fromPartition(partition));

  registerWorkerClientHints(session.fromPartition(WORKER_PARTITION));
  registerWorkerClientHints(session.fromPartition('persist:url-parser'));
  registerWorkerClientHints(session.fromPartition('persist:browser-flow'));
  registerWorkerClientHints(session.fromPartition('persist:youtube'));
  registerWorkerClientHints(session.fromPartition('persist:gmaps'));
  registerWorkerClientHints(session.fromPartition(LYRICS_VIEWER_PARTITION));
  for (const partition of sitePartitions) registerWorkerClientHints(session.fromPartition(partition));

  refusePageReaderDownloads((partition) => session.fromPartition(partition), sendLog);
  refusePagePermissions((partition) => session.fromPartition(partition), sendLog);
  blockNetworkShares(session.defaultSession, app.getAppPath(), sendLog);

  initSecretHealthBridge();
  await Promise.all([initSensitiveConfig(), probeStoredSecrets()]);
  applyChatTargetDefault();

  setupPlatformIcons();
  await loadInitialLanguages();
  setupWindows();

  reportStoreRecoveries();

  flowManager = initFlowManager({ queue, telegramRuntime, lineRuntime, socketBots });
  setYobiControlHost(yobiControlHostFor(flowManager, queue, { telegram: telegramRuntime, line: lineRuntime, socket: socketBots }));
  initMcp();

  if (process.platform === 'darwin' && getMainWin()?.isVisible()) {
    getMainWin()?.focus();
  }

  setupTrayAndCloseBehavior();
  setupAppMenu();

  setupIpcHandlers({
    queue,
    telegramRuntime,
    lineRuntime,
    socketBots,
    yobiApiRuntime,
    getMainWin,
    bindHotkey,
    bindQuickExportHotkey,
    bindRegionHotkey,
    checkForUpdates,
    installUpdate,
    flowManager: flowManager!,
    ...buildTrayIpcCallbacks(),
  });

  bindHotkey();
  bindQuickExportHotkey();
  void bindRegionHotkeyAtLaunch(loadFlowsFromDisk);
  void reportSecretHealth();
  telegramRuntime.syncWithConfig().catch(() => undefined);
  lineRuntime.syncWithConfig().catch(() => undefined);
  for (const runtime of Object.values(socketBots)) void runtime.syncWithConfig();
  void yobiApiRuntime.syncWithConfig();
  startModelCatalogRefresh();
  void migrateLegacyToolFolders().catch((err) => sendLog(`⚠️ Could not move the download tools into fixed folders: ${err instanceof Error ? err.message : String(err)}`));
  startYtdlUpdateSchedule();
  startManagedToolUpdates();
  void cleanupYtdlJobs().catch(() => {});
  startDownloadsSweep();
  startTrashSweep(() => { void broadcastTrashChanged(); });
  startRestorePointSweep(() => { void broadcastRestorePoints(); });
  void fileBotConversationsOnce().catch((err: unknown) => {
    sendLog(`⚠️ Could not file the bot conversations into folders: ${err instanceof Error ? err.message : String(err)}`);
  });
  startPerplexityVisitorWipe();
  stopOutputFileWatch = startOutputFileWatch();
  stopLineFollows = startLineFollows(sendLog);
  sendLog(config.hotkey
    ? `✅ Ready — copy text and press ${config.hotkey}`
    : '✅ Ready — the ask hotkey is switched off');
});

app.on('before-quit', (event) => {
  if (holdQuitForSecretWrites(event, () => app.quit())) return;
  if (holdQuitForUnansweredSends(event, () => app.quit())) return;
  sendLog('🔄 App closing — shutting down services...');
  setAppQuitting(true);
  flushMetrics();
  flushFlowMetrics();
  destroyTray();
  flowManager?.shutdown();
  stopYtdlUpdateSchedule();
  stopManagedToolUpdates();
  stopOutputFileWatch?.();
  void stopLineFollows?.();
  void closeAllBrowsers();
  void telegramRuntime.shutdown();
  void lineRuntime.shutdown();
  for (const runtime of Object.values(socketBots)) void runtime.shutdown();
  void yobiApiRuntime.shutdown();
});

app.on('quit', () => {
  sendLog('🛑 App quitting — cleaning up resources...');
  unregisterAll();
  if (powerSaveBlockerId !== null) {
    powerSaveBlocker.stop(powerSaveBlockerId);
    powerSaveBlockerId = null;
  }
  sendLog('✅ Cleanup complete — app exit');
  flushLogFileSync();
});

app.on('will-quit', () => {
  unregisterAll();
});

app.on('window-all-closed', () => {
  if (isTrayCreated()) return;
  if (process.platform !== 'darwin') {
    void app.quit();
  }
});

app.on('activate', () => {
  const mainWin = getMainWin();
  if (!mainWin || mainWin.isDestroyed()) {
    createMainWindow();
    setMainWindow(getMainWin());
  }
});
