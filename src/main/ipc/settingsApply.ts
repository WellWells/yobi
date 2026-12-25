import { ANALYSIS_TARGET_FIELDS, IPC } from '../../shared/types';
import { setImageSkillControl } from '../agentSkills/skillStore';
import type { BotPlatform, BotRuntimeStatus, CaptureSettings, HotkeyBindResult, LinkAnalysisPreferences } from '../../shared/types';
import { isThemePreference } from '../../shared/themes';
import { mergeReadingPrefs, readingPrefsFromConfig, readingPrefsToConfig } from '../../shared/readingPrefs';
import type { ReadingPrefs } from '../../shared/readingPrefs';
import { isLinkRecognitionTarget, withLinkRecognition } from '../../shared/linkRecognition';
import type { LinkRecognitionState } from '../../shared/linkRecognition';
import { isRegisterableAccelerator } from '../../shared/shortcuts';
import { PROMPT_TEMPLATE_MAX_CHARS } from '../../shared/promptAuthor';
import { normalizeStoryStyle } from '../../shared/storyPrompts';
import {
  config,
  saveConfig,
  normalizePromptPreferences,
  normalizeCaptureSettings,
  normalizeQuickExport,
  normalizeHiddenSources,
  normalizeNotifyEvents,
} from '../config';
import type { Config } from '../config';
import { normalizeBotByokCommands, normalizeBuiltinCommands, normalizeLinkAnalysisPreferences, normalizeProviderCommands } from '../configNormalizers';
import { sendLog, sendToRenderer, applyLaunchAtStartup, setNotifyEnabled } from '../helpers';
import { wouldCollide } from '../hotkey';
import { loadLanguageData, setLangCache } from '../i18n';
import { isSelectableAnalysisTarget } from '../linkAnalysis';
import { broadcastLinkRecognition, currentLinkRecognition } from '../linkRecognition';
import { rebroadcastFlowMetrics } from '../flowMetrics';
import { announceSkills } from './skills';
import { applyBotEnabled } from './botSwitch';
import type { BotSwitchResult } from './botSwitch';
import type { IpcContext } from './context';

let ctx: IpcContext | null = null;

export function setSettingsContext(next: IpcContext): void {
  ctx = next;
  setImageSkillControl({
    read: () => config.builtinCommands.imageToolsEnabled !== false,
    write: async (enabled) => {
      await applyBuiltinCommands({ ...config.builtinCommands, imageToolsEnabled: enabled });
      sendToRenderer(IPC.SETTINGS_CHANGED);
    },
  });
}

export type PlainFlag = 'syncSystemLanguageToModel' | 'oneShotTemporaryChat' | 'providerFallback' | 'showTokenUsage' | 'showRecap' | 'backdropMotion';

export function applyPlainFlag(key: PlainFlag, enabled: unknown): void {
  const value = Boolean(enabled);
  config[key] = value;
  saveConfig({ [key]: value } as Partial<Config>);
}

export function applyHotkey(raw: unknown): HotkeyBindResult {
  const next = typeof raw === 'string' ? raw : '';
  if (!isRegisterableAccelerator(next)) return 'taken';
  if (wouldCollide(next, config.hotkey, config.quickExport.hotkey, config.regionHotkey)) return 'conflict';

  const previous = config.hotkey;
  config.hotkey = next;
  if (ctx && !ctx.bindHotkey()) {
    config.hotkey = previous;
    ctx.bindHotkey();
    sendLog(`⌨️  ${next} was refused by the system — keeping ${previous}`);
    return 'taken';
  }
  saveConfig({ hotkey: next });
  if (next) sendLog(`⌨️  Hotkey updated to: ${next}`);
  return 'ok';
}

export function applyRegionHotkey(raw: unknown): HotkeyBindResult {
  const next = typeof raw === 'string' ? raw.trim() : '';
  if (!isRegisterableAccelerator(next)) return 'taken';
  if (wouldCollide(next, config.regionHotkey, config.hotkey, config.quickExport.hotkey)) return 'conflict';

  const previous = config.regionHotkey;
  config.regionHotkey = next;
  if (ctx && !ctx.bindRegionHotkey()) {
    config.regionHotkey = previous;
    ctx.bindRegionHotkey();
    sendLog(`⌨️  ${next} was refused by the system — keeping ${previous}`);
    return 'taken';
  }
  saveConfig({ regionHotkey: next });
  if (next) sendLog(`⌨️  Screen region hotkey updated to: ${next}`);
  return 'ok';
}

export function applyQuickExport(settings: unknown): HotkeyBindResult {
  const next = normalizeQuickExport(settings);
  if (wouldCollide(next.hotkey, config.quickExport.hotkey, config.hotkey, config.regionHotkey)) return 'conflict';

  const previousHotkey = config.quickExport.hotkey;
  config.quickExport = next;
  if (next.hotkey === previousHotkey) {
    saveConfig({ quickExport: config.quickExport });
    return 'ok';
  }
  if (ctx && !ctx.bindQuickExportHotkey()) {
    config.quickExport = { ...next, hotkey: previousHotkey };
    ctx.bindQuickExportHotkey();
    saveConfig({ quickExport: config.quickExport });
    sendLog(`⌨️  ${next.hotkey} was refused by the system — keeping ${previousHotkey}`);
    return 'taken';
  }
  saveConfig({ quickExport: config.quickExport });
  return 'ok';
}

export function applyHiddenSources(raw: unknown): void {
  const next = normalizeHiddenSources(raw);
  config.hiddenProviders = next.providers;
  config.hiddenByokIds = next.byokIds;
  config.hiddenByokGroupIds = next.byokGroupIds;
  saveConfig({
    hiddenProviders: config.hiddenProviders,
    hiddenByokIds: config.hiddenByokIds,
    hiddenByokGroupIds: config.hiddenByokGroupIds,
  });
  sendToRenderer(IPC.BYOK_CHANGED);
  void ctx?.telegramRuntime.refreshBotCommands();
}

export function applyPromptPreferences(raw: unknown): void {
  config.promptPreferences = normalizePromptPreferences(raw);
  saveConfig({ promptPreferences: config.promptPreferences });
}

export function applyLinkAnalysis(raw: unknown): LinkAnalysisPreferences {
  const next = normalizeLinkAnalysisPreferences(raw);
  if (next.mapsPrompt.length > PROMPT_TEMPLATE_MAX_CHARS) throw new Error('Maps prompt is too long');
  if (ANALYSIS_TARGET_FIELDS.some((field) => !isSelectableAnalysisTarget(next[field]))) {
    throw new Error('Unknown analysis model');
  }
  saveConfig({ linkAnalysis: next });
  return config.linkAnalysis;
}

export function applyStoryStyle(raw: unknown): void {
  config.storyStyle = normalizeStoryStyle(raw);
  saveConfig({ storyStyle: config.storyStyle });
}

export function applyYoutubePrompt(raw: unknown): void {
  config.youtubePrompt = typeof raw === 'string' ? raw : '';
  saveConfig({ youtubePrompt: config.youtubePrompt });
}

export function applyResponseTimeout(ms: unknown): boolean {
  const clamped = Math.max(15_000, Math.min(300_000, Number(ms)));
  if (!Number.isFinite(clamped)) return false;
  config.responseTimeout = clamped;
  saveConfig({ responseTimeout: clamped });
  return true;
}

export function applyNotifyOnComplete(enabled: unknown): void {
  config.notifyOnComplete = Boolean(enabled);
  setNotifyEnabled(config.notifyOnComplete);
  saveConfig({ notifyOnComplete: config.notifyOnComplete });
  sendLog(`🔔 Completion notification ${config.notifyOnComplete ? 'enabled' : 'disabled'}`);
  ctx?.onTrayMenuRebuild?.();
}

export function applyNotifyEvents(raw: unknown): void {
  config.notifyEvents = normalizeNotifyEvents(raw);
  saveConfig({ notifyEvents: config.notifyEvents });
}

export function applyLaunchAtStartupSetting(enabled: unknown): void {
  config.launchAtStartup = Boolean(enabled);
  saveConfig({ launchAtStartup: config.launchAtStartup });
  applyLaunchAtStartup(config.launchAtStartup, config.closeToTray);
  ctx?.onTrayMenuRebuild?.();
}

export function applyCloseToTray(enabled: unknown): void {
  config.closeToTray = Boolean(enabled);
  saveConfig({ closeToTray: config.closeToTray });
  applyLaunchAtStartup(config.launchAtStartup, config.closeToTray);
  ctx?.onTraySettingsChanged?.();
}

export function applyMetricsEnabled(enabled: unknown): void {
  config.metricsEnabled = Boolean(enabled);
  saveConfig({ metricsEnabled: config.metricsEnabled });
  sendLog(`📊 Usage statistics ${config.metricsEnabled ? 'enabled' : 'disabled'}`);
}

export function applyTheme(theme: unknown): boolean {
  if (!isThemePreference(theme)) return false;
  saveConfig({ theme });
  return true;
}

export function applyLayoutMode(layoutMode: unknown): void {
  saveConfig({ layoutMode: layoutMode === 'side-by-side' ? 'side-by-side' : 'stacked' });
}

export function applyMarkdownZoom(zoom: unknown): void {
  saveConfig({ markdownZoom: Math.min(200, Math.max(70, Math.round(Number(zoom) / 10) * 10)) });
}

export function applyReadingPrefs(patch: unknown): ReadingPrefs {
  const next = mergeReadingPrefs(readingPrefsFromConfig(config), patch);
  saveConfig(readingPrefsToConfig(next));
  return next;
}

export function applyCaptureSettings(settings: unknown): void {
  config.captureSettings = normalizeCaptureSettings(settings as CaptureSettings);
  saveConfig({ captureSettings: config.captureSettings });
}

export function applyLinkRecognition(target: unknown, on: unknown): LinkRecognitionState {
  const current = currentLinkRecognition();
  const shown = target === 'maps' || target === 'sites' || current.sites.some((entry) => entry.site === target);
  if (!isLinkRecognitionTarget(target) || typeof on !== 'boolean' || !shown) return current;
  config.linkRecognition = withLinkRecognition(config.linkRecognition ?? {}, target, on);
  saveConfig({ linkRecognition: config.linkRecognition });
  broadcastLinkRecognition();
  return currentLinkRecognition();
}

export function applyLocale(lang: unknown, markUserSet: boolean): boolean {
  const nextLocale = (typeof lang === 'string' ? lang : '').trim();
  if (!nextLocale) return false;
  config.locale = nextLocale;
  if (markUserSet) config.localeSetByUser = true;
  saveConfig(markUserSet ? { locale: nextLocale, localeSetByUser: true } : { locale: nextLocale });
  broadcastLinkRecognition();
  announceSkills();
  void loadLanguageData(nextLocale).then((data) => {
    if (!data) return;
    setLangCache(data);
    rebroadcastFlowMetrics();
    ctx?.onTrayMenuRebuild?.();
    ctx?.telegramRuntime.syncWithConfig().catch(() => undefined);
  });
  return true;
}

export async function applyBuiltinCommands(value: unknown): Promise<boolean> {
  config.builtinCommands = normalizeBuiltinCommands(value);
  saveConfig({ builtinCommands: config.builtinCommands });
  return refreshBotCommandMenu();
}

function botRuntimeOf(platform: BotPlatform) {
  if (!ctx) return null;
  if (platform === 'telegram') return ctx.telegramRuntime;
  return platform === 'line' ? ctx.lineRuntime : ctx.socketBots[platform];
}

export function setBotEnabled(platform: BotPlatform, enabled: boolean): Promise<BotSwitchResult> {
  return applyBotEnabled(platform, enabled, botRuntimeOf(platform));
}

export function botRuntimeStatus(platform: BotPlatform): BotRuntimeStatus | 'stopping' | null {
  return botRuntimeOf(platform)?.getSnapshot().status ?? null;
}

export function applyTelegramReplaceLink(enabled: unknown): void {
  config.telegram.replaceLinkMessage = enabled === true;
  saveConfig({ telegram: config.telegram });
}

export async function applyProviderCommands(value: unknown): Promise<boolean> {
  config.providerCommands = normalizeProviderCommands(value);
  saveConfig({ providerCommands: config.providerCommands });
  return refreshBotCommandMenu();
}

export async function applyBotByokCommands(value: unknown): Promise<boolean> {
  config.botByokCommands = normalizeBotByokCommands(value);
  saveConfig({ botByokCommands: config.botByokCommands });
  return refreshBotCommandMenu();
}

export async function refreshBotCommandMenu(): Promise<boolean> {
  try {
    await ctx?.telegramRuntime.refreshBotCommands();
    return true;
  } catch (err: unknown) {
    sendLog(`⚠️ Failed to refresh the Telegram command menu: ${(err as Error).message}`);
    return false;
  }
}
