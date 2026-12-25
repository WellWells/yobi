import { ipcMain, app, shell } from 'electron';
import * as fs from 'node:fs/promises';
import { IPC, isByokTargetUrl } from '../../shared/types';
import type { CaptureSettings, QuickExportSettings, HiddenSources, HotkeyBindResult, SecretScope, SecretTarget } from '../../shared/types';
import { readingPrefsFromConfig } from '../../shared/readingPrefs';
import { normalizeStoryStyle } from '../../shared/storyPrompts';
import { mergeSidebarView, normalizeSidebarView } from '../../shared/sidebarView';
import { setChatTarget } from '../chatTarget';
import { config, saveConfig, clearStoredSecret, getHiddenSources } from '../config';
import type { Config } from '../config';
import { sendLog, applyLaunchAtStartup, relaunchApp, systemRefusesNotices } from '../helpers';
import { getLogDir, queryLogHistory } from '../logFile';
import type { LogHistoryRequest } from '../../shared/logLine';
import { getAppVersion } from '../appVersion';
import { getMetricsSnapshot, resetMetrics } from '../metrics';
import { dismissFlowHabit, flowHabitFor, getFlowMetricsView, resetFlowMetrics } from '../flowMetrics';
import { getConversationTokenStats } from '../conversationTokenStats';
import { loadLanguageData, setLangCache, setEnCache } from '../i18n';
import { requestFactoryReset } from '../factoryReset';
import { getSecretHealth, isSecretEncryptionAvailable } from '../secretHealth';
import { clearAuthRecord } from '../mcp/mcpTokenStore';
import { getMcpRegistry } from '../mcp';
import { setDataKey } from '../dataKeyStore';
import { refreshSecretCipher } from '../configEncryption';
import { probeStoredSecrets } from '../bootstrap/secretHealthSetup';
import { clearBrokenCalendarSecret } from '../calendar/calendarStore';
import { flushPendingTempChatResult, isTempChatMode, setTempChatMode } from '../tempChat';
import { getWorkerWin } from '../windows';
import { releaseHotkeySlots, setHotkeyPaused } from '../hotkey';
import { normalizeShortcuts } from '../configNormalizers';
import type { ShortcutOverride } from '../../shared/shortcuts';
import type { LinkRecognitionState } from '../../shared/linkRecognition';
import { currentLinkRecognition } from '../linkRecognition';
import { buildSettingsSnapshot } from './context';
import { followRestoredLineSettings } from './lineAccounts';
import {
  applyCaptureSettings, applyCloseToTray, applyHiddenSources, applyHotkey, applyLaunchAtStartupSetting, applyLayoutMode,
  applyLinkAnalysis, applyLinkRecognition, applyMarkdownZoom, applyMetricsEnabled, applyNotifyEvents, applyNotifyOnComplete,
  applyPlainFlag, applyPromptPreferences, applyQuickExport, applyReadingPrefs, applyRegionHotkey, applyResponseTimeout,
  applyStoryStyle, applyTheme, applyYoutubePrompt, setSettingsContext,
} from './settingsApply';
import type { IpcContext } from './context';

const NOTIFY_SYSTEM_PAGE: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'ms-settings:notifications',
  darwin: 'x-apple.systempreferences:com.apple.Notifications-Settings.extension',
};

export function applyImportedConfigLiveEffects(importedConfig: Config, ctx: IpcContext): void {
  releaseHotkeySlots();
  ctx.bindHotkey();
  ctx.bindQuickExportHotkey();
  ctx.bindRegionHotkey();
  applyLaunchAtStartup(importedConfig.launchAtStartup, importedConfig.closeToTray);
  ctx.onTraySettingsChanged?.();
  ctx.onTrayMenuRebuild?.();

  if (!isByokTargetUrl(importedConfig.targetUrl)) {
    const worker = getWorkerWin();
    if (worker && !worker.isDestroyed()) {
      void worker.loadURL(importedConfig.targetUrl).catch(() => {
        sendLog('⚠️ Failed to reload worker after config import');
      });
    }
  }

  void loadLanguageData(importedConfig.locale).then((data) => {
    if (data) setLangCache(data);
  });
  void loadLanguageData('en-US').then((data) => {
    if (data) setEnCache(data);
  });

  getMcpRegistry()?.syncWithConfig();

  ctx.telegramRuntime.syncWithConfig().catch(() => undefined);
  ctx.lineRuntime.syncWithConfig().catch(() => undefined);
  for (const [platform, runtime] of Object.entries(ctx.socketBots)) if (platform !== 'lineSelf') void runtime.syncWithConfig();
  followRestoredLineSettings();
}

const SECRET_SCOPES = new Set<SecretScope>(['telegram', 'line', 'discord', 'slack', 'smtp', 'byok', 'mcp', 'dataKey', 'calendar']);

function parseSecretTarget(raw: unknown): SecretTarget | null {
  if (!raw || typeof raw !== 'object') return null;
  const { scope, id, field } = raw as Record<string, unknown>;
  if (typeof scope !== 'string' || !SECRET_SCOPES.has(scope as SecretScope)) return null;
  if (typeof id !== 'string' || typeof field !== 'string') return null;
  return { scope: scope as SecretScope, id, field };
}

async function clearBrokenSecret(raw: unknown): Promise<{ ok: boolean }> {
  const target = parseSecretTarget(raw);
  if (!target) return { ok: false };
  if (!(await refreshSecretCipher())) return { ok: false };

  if (target.scope === 'mcp') clearAuthRecord(target.id);
  else if (target.scope === 'dataKey') await setDataKey(target.id, '');
  else if (target.scope === 'calendar') clearBrokenCalendarSecret(target.id);
  else clearStoredSecret(target.scope, target.id, target.field);

  sendLog(`🗑️ Removed an unreadable stored secret: ${target.scope}.${target.field}`);
  return { ok: true };
}

function withChanges<T extends object>(saved: T, changes: unknown): T {
  return { ...saved, ...(changes && typeof changes === 'object' ? changes : {}) };
}

export function registerSettingsHandlers(ctx: IpcContext): void {
  ipcMain.handle(IPC.GET_SECRET_HEALTH, async () => {
    const wasAvailable = isSecretEncryptionAvailable();
    if (await refreshSecretCipher() && !wasAvailable) await probeStoredSecrets();
    return getSecretHealth();
  });
  ipcMain.handle(IPC.DELETE_BROKEN_SECRET, (_event, raw: unknown) => clearBrokenSecret(raw));

  setSettingsContext(ctx);

  ipcMain.handle(IPC.GET_HOTKEY, () => config.hotkey);
  ipcMain.handle(IPC.UPDATE_HOTKEY, (_event, newHotkey: string): HotkeyBindResult => applyHotkey(newHotkey));

  ipcMain.handle(IPC.GET_REGION_HOTKEY, () => config.regionHotkey);
  ipcMain.handle(IPC.UPDATE_REGION_HOTKEY, (_event, raw: unknown): HotkeyBindResult => applyRegionHotkey(raw));

  ipcMain.handle(IPC.SET_HOTKEY_PAUSED, (_event, paused: boolean) => {
    setHotkeyPaused(paused);
    return true;
  });

  ipcMain.handle(IPC.GET_SHORTCUTS, () => config.shortcuts);
  ipcMain.handle(IPC.UPDATE_SHORTCUTS, (_event, changes: Record<string, ShortcutOverride | null>) => {
    const shortcuts = normalizeShortcuts(withChanges(config.shortcuts, changes));
    config.shortcuts = shortcuts;
    saveConfig({ shortcuts });
    return shortcuts;
  });

  ipcMain.handle(IPC.GET_AI_URL, () => config.targetUrl);
  ipcMain.handle(IPC.UPDATE_AI_URL, (_event, nextUrl: string) => {
    setChatTarget(nextUrl);
    return true;
  });

  ipcMain.handle(IPC.GET_HIDDEN_SOURCES, (): HiddenSources => getHiddenSources());

  ipcMain.handle(IPC.UPDATE_HIDDEN_SOURCES, (_event, raw: unknown) => {
    applyHiddenSources(raw);
    return { ok: true as const };
  });

  ipcMain.handle(IPC.GET_PROMPT_PREFERENCES, () => config.promptPreferences);
  ipcMain.handle(IPC.UPDATE_PROMPT_PREFERENCES, (_event, prefs: unknown) => {
    applyPromptPreferences(withChanges(config.promptPreferences, prefs));
    return true;
  });

  ipcMain.handle(IPC.GET_YOUTUBE_PROMPT, () => config.youtubePrompt);
  ipcMain.handle(IPC.GET_STORY_STYLE, () => normalizeStoryStyle(config.storyStyle));
  ipcMain.handle(IPC.UPDATE_STORY_STYLE, (_event, style: unknown) => {
    applyStoryStyle(style);
    return config.storyStyle;
  });
  ipcMain.handle(IPC.GET_LINK_ANALYSIS_PREFERENCES, () => config.linkAnalysis);
  ipcMain.handle(IPC.UPDATE_LINK_ANALYSIS_PREFERENCES, (_event, prefs: unknown) => applyLinkAnalysis(withChanges(config.linkAnalysis, prefs)));
  ipcMain.handle(IPC.UPDATE_YOUTUBE_PROMPT, (_event, prompt: unknown) => {
    applyYoutubePrompt(prompt);
    return true;
  });

  ipcMain.handle(IPC.GET_RESPONSE_TIMEOUT, () => config.responseTimeout);
  ipcMain.handle(IPC.UPDATE_RESPONSE_TIMEOUT, (_event, ms: number) => applyResponseTimeout(ms));

  ipcMain.handle(IPC.GET_SYNC_SYSTEM_LANGUAGE_TO_MODEL, () => config.syncSystemLanguageToModel);
  ipcMain.handle(IPC.UPDATE_SYNC_SYSTEM_LANGUAGE_TO_MODEL, (_event, enabled: boolean) => {
    applyPlainFlag('syncSystemLanguageToModel', enabled);
    return true;
  });

  ipcMain.handle(IPC.GET_ONE_SHOT_TEMPORARY_CHAT, () => config.oneShotTemporaryChat);
  ipcMain.handle(IPC.UPDATE_ONE_SHOT_TEMPORARY_CHAT, (_event, enabled: boolean) => {
    applyPlainFlag('oneShotTemporaryChat', enabled);
    return true;
  });

  ipcMain.handle(IPC.GET_PROVIDER_FALLBACK, () => config.providerFallback);
  ipcMain.handle(IPC.UPDATE_PROVIDER_FALLBACK, (_event, enabled: boolean) => {
    applyPlainFlag('providerFallback', enabled);
    return true;
  });

  ipcMain.handle(IPC.GET_NOTIFY_ON_COMPLETE, () => config.notifyOnComplete);
  ipcMain.handle(IPC.UPDATE_NOTIFY_ON_COMPLETE, (_event, enabled: boolean) => {
    applyNotifyOnComplete(enabled);
    return true;
  });

  ipcMain.handle(IPC.GET_NOTIFY_REFUSED, () => systemRefusesNotices());
  ipcMain.handle(IPC.OPEN_NOTIFY_SYSTEM_SETTINGS, async () => {
    const page = NOTIFY_SYSTEM_PAGE[process.platform];
    if (page) await shell.openExternal(page);
  });
  ipcMain.handle(IPC.GET_NOTIFY_EVENTS, () => config.notifyEvents);
  ipcMain.handle(IPC.UPDATE_NOTIFY_EVENTS, (_event, prefs: unknown) => {
    applyNotifyEvents(withChanges(config.notifyEvents, prefs));
    return config.notifyEvents;
  });

  ipcMain.handle(IPC.GET_LAUNCH_AT_STARTUP, () => config.launchAtStartup);
  ipcMain.handle(IPC.UPDATE_LAUNCH_AT_STARTUP, (_event, enabled: boolean) => {
    applyLaunchAtStartupSetting(enabled);
    return true;
  });

  ipcMain.handle(IPC.RESET_SETTINGS, async () => {
    await requestFactoryReset();
    sendLog('♻️ Factory reset scheduled — relaunching Yobi');
    relaunchApp('factory reset');
    return buildSettingsSnapshot();
  });

  ipcMain.handle(IPC.OPEN_CONFIG_DIR, async () => {
    const configDir = app.getPath('userData');
    await fs.mkdir(configDir, { recursive: true });
    const error = await shell.openPath(configDir);
    return error === '';
  });

  ipcMain.handle(IPC.OPEN_LOG_DIR, async () => {
    const logDir = getLogDir();
    await fs.mkdir(logDir, { recursive: true });
    const error = await shell.openPath(logDir);
    return error === '';
  });

  ipcMain.handle(IPC.LOG_HISTORY, (_event, request: LogHistoryRequest) => queryLogHistory(request));

  ipcMain.handle(IPC.GET_APP_VERSION, () => getAppVersion());
  ipcMain.handle(IPC.GET_UPDATE_SOURCE, () => (process.windowsStore ? 'store' : 'github'));

  ipcMain.handle(IPC.GET_THEME, () => config.theme);
  ipcMain.handle(IPC.UPDATE_THEME, (_event, theme: string) => applyTheme(theme));
  ipcMain.handle(IPC.GET_BACKDROP_MOTION, () => config.backdropMotion);
  ipcMain.handle(IPC.UPDATE_BACKDROP_MOTION, (_event, moves: boolean) => {
    applyPlainFlag('backdropMotion', moves);
    return true;
  });

  ipcMain.handle(IPC.GET_LAYOUT_MODE, () => config.layoutMode);
  ipcMain.handle(IPC.UPDATE_LAYOUT_MODE, (_event, layoutMode: string) => {
    applyLayoutMode(layoutMode);
    return true;
  });
  ipcMain.handle(IPC.GET_SHOW_TOKEN_USAGE, () => config.showTokenUsage);
  ipcMain.handle(IPC.UPDATE_SHOW_TOKEN_USAGE, (_event, show: boolean) => {
    applyPlainFlag('showTokenUsage', show);
    return true;
  });
  ipcMain.handle(IPC.GET_SHOW_RECAP, () => config.showRecap);
  ipcMain.handle(IPC.UPDATE_SHOW_RECAP, (_event, show: boolean) => {
    applyPlainFlag('showRecap', show);
    return true;
  });
  ipcMain.handle(IPC.GET_LINK_RECOGNITION, (): LinkRecognitionState => currentLinkRecognition());
  ipcMain.handle(IPC.SET_LINK_RECOGNITION, (_event, target: unknown, on: unknown): LinkRecognitionState => applyLinkRecognition(target, on));
  ipcMain.handle(IPC.GET_MARKDOWN_ZOOM, () => config.markdownZoom);
  ipcMain.handle(IPC.UPDATE_MARKDOWN_ZOOM, (_event, zoom: number) => {
    applyMarkdownZoom(zoom);
    return true;
  });
  ipcMain.handle(IPC.GET_READING_PREFS, () => readingPrefsFromConfig(config));
  ipcMain.handle(IPC.UPDATE_READING_PREFS, (_event, patch: unknown) => applyReadingPrefs(patch));
  ipcMain.handle(IPC.GET_SIDEBAR_VIEW, () => normalizeSidebarView(config.sidebarView));
  ipcMain.handle(IPC.UPDATE_SIDEBAR_VIEW, (_event, patch: unknown) => {
    const next = mergeSidebarView(normalizeSidebarView(config.sidebarView), patch);
    saveConfig({ sidebarView: next });
    return next;
  });

  ipcMain.handle(IPC.GET_CAPTURE_SETTINGS, () => config.captureSettings);
  ipcMain.handle(IPC.UPDATE_CAPTURE_SETTINGS, (_event, settings: Partial<CaptureSettings>) => {
    applyCaptureSettings(withChanges(config.captureSettings, settings));
    return true;
  });

  ipcMain.handle(IPC.GET_QUICK_EXPORT, () => config.quickExport);
  ipcMain.handle(IPC.UPDATE_QUICK_EXPORT, (_event, settings: QuickExportSettings): HotkeyBindResult => applyQuickExport(settings));

  ipcMain.handle(IPC.METRICS_GET, () => getMetricsSnapshot());
  ipcMain.handle(IPC.FLOW_METRICS_GET, () => getFlowMetricsView());
  ipcMain.handle(IPC.FLOW_HABIT_GET, (_event, flowId: unknown) => (typeof flowId === 'string' ? flowHabitFor(flowId) : null));
  ipcMain.handle(IPC.FLOW_HABIT_DISMISS, (_event, flowId: unknown) => {
    if (typeof flowId === 'string') dismissFlowHabit(flowId);
  });
  ipcMain.handle(IPC.METRICS_CONVERSATION_TOKENS, () => getConversationTokenStats());
  ipcMain.handle(IPC.METRICS_RESET, () => {
    sendLog('📊 Usage statistics cleared');
    resetFlowMetrics();
    return resetMetrics();
  });
  ipcMain.handle(IPC.GET_METRICS_ENABLED, () => config.metricsEnabled);
  ipcMain.handle(IPC.UPDATE_METRICS_ENABLED, (_event, enabled: boolean) => {
    applyMetricsEnabled(enabled);
    return true;
  });

  ipcMain.handle(IPC.TEMP_CHAT_GET_MODE, () => {
    setImmediate(flushPendingTempChatResult);
    return isTempChatMode();
  });
  ipcMain.handle(IPC.TEMP_CHAT_SET_MODE, (_event, enabled: boolean) => {
    setTempChatMode(Boolean(enabled));
    return true;
  });

  ipcMain.handle(IPC.GET_CLOSE_TO_TRAY, () => config.closeToTray);
  ipcMain.handle(IPC.UPDATE_CLOSE_TO_TRAY, (_event, enabled: boolean) => {
    applyCloseToTray(enabled);
    return true;
  });

}
