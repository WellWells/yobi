import { normalizeAgentAccess } from './agentAccessSettings';
import { normalizeKnowledgeBases } from '../shared/knowledgeBase';
import { normalizeLineAccounts } from '../shared/lineAccountsConfig';
import { DEFAULT_CAPTURE_WIDTH,DEFAULT_SHARE_INSTANCE, MAX_CAPTURE_WIDTH, MIN_CAPTURE_WIDTH, SHARE_EXPIRE_VALUES, clampCaptureMargin, clampCardOpacity, defaultQuickExportHotkey, normalizeShareExpireList } from '../shared/types';
import type {
  ByokGroup, ByokProviderType, CaptureFormat, CaptureSettings, QuickExportFormat, QuickExportSettings,
  HiddenSources, McpServerConfig, NotifyEventPrefs, Provider, ShareExpire, ShareExpireCache, ShareSettings,
} from '../shared/types';
import { BYOK_PROVIDER_TYPES, clampByokConcurrency, defaultByokConcurrency, PROVIDERS, detectByokProviderType } from '../shared/types';
import { isThemePreference } from '../shared/themes';
import { bySiteFlag } from '../shared/siteConnectors';
import { normalizeReadingFont } from '../shared/readingPrefs';
import { normalizeSidebarView } from '../shared/sidebarView';
import { normalizeBotDownloadCap, normalizeBotDownloadCaps, normalizeDownloadsKeep } from '../shared/downloads';
import { normalizeStoryStyle } from '../shared/storyPrompts';
import { normalizeTrustedCommands } from '../shared/trustedCommands';
import { normalizeNetflixBrowser } from './netflix/netflixBrowserState';
import { normalizePeople } from './people/peopleConfig';
import { normalizePromptPreferences } from '../shared/promptPreferences';
import { normalizeYobiApi } from './yobiApi/apiConfig';
import { normalizeLinkRecognition } from '../shared/linkRecognition';
import { DEFAULT_LINK_ANALYSIS, normalizeMapsPhotoCount } from '../shared/types';
import type { LinkAnalysisPreferences } from '../shared/types';
import { slugifyCommandName } from '../shared/mcpCommand';
import { currentMcpUrl } from '../shared/mcpCatalog';
import {
  captureBackgroundStyleOf,
  DEFAULT_CAPTURE_BACKGROUND_STYLE,
  DEFAULT_CAPTURE_PALETTE,
} from '../shared/capturePalettes';
import { defaultStored } from './configTypes';
import { LEGACY_MAIL_ACCOUNT_ID } from './mail/mailIds';
import { normalizeInstanceUrl } from './share/privatebin';
import { normalizeEditorChoice } from './editorPresets';
import type { ByokInstance, Config, TelegramConfig, WindowBounds } from './configTypes';
import { canonicalise, comboOverlaps, SHORTCUTS } from '../shared/shortcuts';
import type { ShortcutOverride } from '../shared/shortcuts';
import {
  normalizeGeminiModelChoice, normalizePerplexityModelChoice, normalizePerplexityModelCatalog,
  normalizeGeminiModelCatalog, normalizeClaudeModelChoice, normalizeClaudeModelCatalog,
  normalizeChatgptModelChoice, normalizeChatgptModelCatalog, normalizeStoredTarget,
} from './configModelNormalizers';
import {
  normalizeLine, normalizeDiscord, normalizeSlack, normalizeLineSelf, legacyAgentCommandTarget,
  deserializePairingConfig, normalizeProviderCommands, normalizeBuiltinCommands, normalizeBotByokCommands,
} from './configBotNormalizers';
import { normalizeMailAccounts } from './configMailNormalizers';

export {
  normalizeGeminiModelChoice, normalizePerplexityModelChoice, normalizePerplexityModelCatalog,
  normalizeGeminiModelCatalog, normalizeClaudeModelChoice, normalizeClaudeModelCatalog,
  normalizeChatgptModelChoice, normalizeChatgptModelCatalog,
} from './configModelNormalizers';
export {
  normalizeLine, normalizeDiscord, normalizeSlack, normalizeLineSelf, normalizeLlmDirect,
  deserializePairingConfig, normalizeTelegramApiId, normalizeTelegramChannels, normalizeProviderCommands,
  normalizeBuiltinCommands, normalizeBotByokCommands,
} from './configBotNormalizers';
export { normalizeSmtp, migrateLegacyMailAccount, sameMailSignIn, normalizeMailAccounts, normalizeImap } from './configMailNormalizers';

type LegacyTelegramConfig = TelegramConfig & { providerCommands?: unknown };

export function regionHotkeyForOlderConfig(hotkey: string, quickExportHotkey: string): string {
  const fallback = defaultStored.regionHotkey;
  const isMac = process.platform === 'darwin';
  const claimed = [hotkey, quickExportHotkey].some((combo) => comboOverlaps(combo, fallback, isMac));
  return claimed ? '' : fallback;
}

export function normalizeConfig(raw: unknown): Config {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<Config>) : {};
  const rawZoom = Number(obj.markdownZoom);
  const clampedZoom = Number.isFinite(rawZoom) && rawZoom >= 70 && rawZoom <= 200
    ? Math.round(rawZoom / 10) * 10
    : 100;

  const inferredLocaleSetByUser = typeof obj.localeSetByUser === 'boolean'
    ? obj.localeSetByUser
    : (typeof obj.locale === 'string' && obj.locale !== 'zh-TW' && obj.locale !== 'en-US');

  const mailAccounts = normalizeMailAccounts(obj.mailAccounts);
  const hidden = normalizeHiddenSources({
    providers: obj.hiddenProviders,
    byokIds: obj.hiddenByokIds,
    byokGroupIds: obj.hiddenByokGroupIds,
  });
  const legacyAgentTarget = legacyAgentCommandTarget(obj.builtinCommands);
  const {
    hiddenDuckaiModelIds: _legacyDuckaiIds,
    hotkeyEnabled: legacyHotkeyEnabled,
    ...current
  } = obj as Partial<Config> & { hiddenDuckaiModelIds?: unknown; hotkeyEnabled?: unknown };

  const hotkey = legacyHotkeyEnabled === false
    ? ''
    : (typeof obj.hotkey === 'string' ? obj.hotkey.trim() : defaultStored.hotkey);
  const quickExport = normalizeQuickExport(obj.quickExport);

  return {
    ...defaultStored,
    ...current,
    targetUrl: normalizeStoredTarget(obj.targetUrl) || defaultStored.targetUrl,
    flowGenerateUrl: normalizeStoredTarget(obj.flowGenerateUrl),
    memoryCurateUrl: normalizeStoredTarget(obj.memoryCurateUrl),
    flowSortUrl: normalizeStoredTarget(obj.flowSortUrl),
    writingToolsUrl: normalizeStoredTarget(obj.writingToolsUrl),
    skillAuthorUrl: normalizeStoredTarget(obj.skillAuthorUrl),
    externalEditor: normalizeEditorChoice(obj.externalEditor),
    externalEditorCommand: typeof obj.externalEditorCommand === 'string' ? obj.externalEditorCommand.trim() : '',
    localeSetByUser: inferredLocaleSetByUser,
    metricsEnabled: obj.metricsEnabled !== false,
    oneShotTemporaryChat: obj.oneShotTemporaryChat !== false,
    providerFallback: obj.providerFallback !== false,
    hotkey,
    regionHotkey: typeof obj.regionHotkey === 'string'
      ? obj.regionHotkey.trim()
      : regionHotkeyForOlderConfig(hotkey, quickExport.hotkey),
    mailEnabled: obj.mailEnabled === true,
    calendarEnabled: obj.calendarEnabled === true,
    lineReaderEnabled: obj.lineReaderEnabled === true,
    thunderbirdEnabled: obj.thunderbirdEnabled === true,
    xConnectorEnabled: obj.xConnectorEnabled === true,
    taiwanRailEnabled: typeof obj.taiwanRailEnabled === 'boolean' ? obj.taiwanRailEnabled : null,
    pttConnectorEnabled: typeof obj.pttConnectorEnabled === 'boolean' ? obj.pttConnectorEnabled : null,
    taiwanLawEnabled: obj.taiwanLawEnabled === true,
    taiwanStockEnabled: typeof obj.taiwanStockEnabled === 'boolean' ? obj.taiwanStockEnabled : null,
    taiwanLifeEnabled: typeof obj.taiwanLifeEnabled === 'boolean' ? obj.taiwanLifeEnabled : null,
    taiwanCompanyEnabled: obj.taiwanCompanyEnabled === true,
    yahooRealtimeEnabled: obj.yahooRealtimeEnabled === true,
    lyricsConnectorEnabled: obj.lyricsConnectorEnabled !== false,
    mapsConnectorEnabled: obj.mapsConnectorEnabled !== false,
    youtubeConnectorEnabled: obj.youtubeConnectorEnabled !== false,
    translateConnectorEnabled: obj.translateConnectorEnabled !== false,
    pageConnectorEnabled: obj.pageConnectorEnabled !== false,
    officeConnectorEnabled: obj.officeConnectorEnabled === true,
    yobiConnectorEnabled: obj.yobiConnectorEnabled !== false,
    linkRecognition: normalizeLinkRecognition(obj.linkRecognition),
    ...bySiteFlag((row) => obj[row.flag] === true),
    notifyEvents: normalizeNotifyEvents(obj.notifyEvents),
    youtubePrompt: typeof obj.youtubePrompt === 'string' ? obj.youtubePrompt : defaultStored.youtubePrompt,
    storyStyle: normalizeStoryStyle(obj.storyStyle),
    theme: isThemePreference(obj.theme) ? obj.theme : defaultStored.theme,
    backdropMotion: obj.backdropMotion !== false,
    layoutMode: obj.layoutMode === 'side-by-side' ? 'side-by-side' : 'stacked',
    markdownZoom: clampedZoom,
    readingFont: normalizeReadingFont(obj.readingFont),
    readingFullWidth: obj.readingFullWidth === true,
    sidebarView: normalizeSidebarView(obj.sidebarView),
    captureSettings: normalizeCaptureSettings(obj.captureSettings),
    quickExport,
    shortcuts: normalizeShortcuts(obj.shortcuts),
    share: normalizeShareSettings(obj.share),
    windowBounds: normalizeWindowBounds(obj.windowBounds),
    promptPreferences: normalizePromptPreferences(obj.promptPreferences),
    linkAnalysis: normalizeLinkAnalysisPreferences(obj.linkAnalysis),
    providerCommands: normalizeProviderCommands(
      obj.providerCommands ?? (obj.telegram as LegacyTelegramConfig | undefined)?.providerCommands,
    ),
    builtinCommands: normalizeBuiltinCommands(obj.builtinCommands),
    botByokCommands: normalizeBotByokCommands(obj.botByokCommands),
    telegram: deserializePairingConfig(obj.telegram, legacyAgentTarget),
    line: normalizeLine(obj.line, legacyAgentTarget),
    discord: normalizeDiscord(obj.discord),
    slack: normalizeSlack(obj.slack),
    lineSelf: normalizeLineSelf(obj.lineSelf),
    lineAccounts: normalizeLineAccounts(obj.lineAccounts),
    mailAccounts,
    mailDefaultId: mailAccounts.some((account) => account.id === obj.mailDefaultId) ? String(obj.mailDefaultId) : '',
    byokInstances: normalizeByokInstances(obj.byokInstances),
    byokGroups: normalizeByokGroups(obj.byokGroups),
    mcpServers: normalizeMcpServers(obj.mcpServers),
    knowledgeBases: normalizeKnowledgeBases(obj.knowledgeBases),
    hiddenProviders: hidden.providers,
    hiddenByokIds: hidden.byokIds,
    hiddenByokGroupIds: hidden.byokGroupIds,
    geminiModel: normalizeGeminiModelChoice(obj.geminiModel),
    geminiModelCatalog: normalizeGeminiModelCatalog(obj.geminiModelCatalog),
    claudeModel: normalizeClaudeModelChoice(obj.claudeModel),
    claudeModelCatalog: normalizeClaudeModelCatalog(obj.claudeModelCatalog),
    chatgptModel: normalizeChatgptModelChoice(obj.chatgptModel),
    chatgptModelCatalog: normalizeChatgptModelCatalog(obj.chatgptModelCatalog),
    perplexityModel: normalizePerplexityModelChoice(obj.perplexityModel),
    perplexityModelCatalog: normalizePerplexityModelCatalog(obj.perplexityModelCatalog),
    downloadsKeep: normalizeDownloadsKeep(obj.downloadsKeep),
    botDownloadCap: normalizeBotDownloadCap(obj.botDownloadCap),
    botDownloadCaps: normalizeBotDownloadCaps(obj.botDownloadCaps),
    agentAccess: normalizeAgentAccess(obj.agentAccess),
    agentTrustedCommands: normalizeTrustedCommands(obj.agentTrustedCommands, process.platform),
    netflixBrowser: normalizeNetflixBrowser(obj.netflixBrowser),
    yobiApi: normalizeYobiApi(obj.yobiApi),
    people: normalizePeople(obj.people),
  };
}

export function normalizeLinkAnalysisPreferences(raw: unknown): LinkAnalysisPreferences {
  const obj = raw && typeof raw === 'object' ? raw as Partial<LinkAnalysisPreferences> : {};
  return {
    mapsTargetUrl: normalizeStoredTarget(obj.mapsTargetUrl),
    articleTargetUrl: normalizeStoredTarget(obj.articleTargetUrl),
    stickerEmojiTargetUrl: normalizeStoredTarget(obj.stickerEmojiTargetUrl),
    mapsPrompt: typeof obj.mapsPrompt === 'string' ? obj.mapsPrompt : '',
    mapsPhotos: typeof obj.mapsPhotos === 'boolean' ? obj.mapsPhotos : DEFAULT_LINK_ANALYSIS.mapsPhotos,
    mapsPhotoCount: normalizeMapsPhotoCount(obj.mapsPhotoCount),
    mapsPhotosHd: typeof obj.mapsPhotosHd === 'boolean' ? obj.mapsPhotosHd : DEFAULT_LINK_ANALYSIS.mapsPhotosHd,
  };
}

function normalizeStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const value = item.trim();
    if (value) seen.add(value);
  }
  return [...seen];
}

export function normalizeHiddenSources(raw: unknown): HiddenSources {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<HiddenSources>) : {};
  const known = new Set<string>(PROVIDERS);
  return {
    providers: normalizeStringList(obj.providers).filter((p): p is Provider => known.has(p)),
    byokIds: normalizeStringList(obj.byokIds),
    byokGroupIds: normalizeStringList(obj.byokGroupIds),
  };
}

function resolveStoredProviderType(rawType: unknown, baseUrl: string): ByokProviderType {
  const known = BYOK_PROVIDER_TYPES.includes(rawType as ByokProviderType)
    ? (rawType as ByokProviderType)
    : null;
  if (!known) return detectByokProviderType(baseUrl);
  if (known === 'openai' && detectByokProviderType(baseUrl) !== 'openai') {
    return detectByokProviderType(baseUrl);
  }
  return known;
}

export function storedByokConcurrency(raw: unknown, type: ByokProviderType): { concurrency?: number } {
  const count = clampByokConcurrency(raw);
  return count === null || count === defaultByokConcurrency(type) ? {} : { concurrency: count };
}

export function normalizeByokInstances(raw: unknown): ByokInstance[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const instances: ByokInstance[] = [];
  for (const item of raw) {
    const entry = (item && typeof item === 'object') ? (item as Partial<ByokInstance>) : {};
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const baseUrl = typeof entry.baseUrl === 'string' ? entry.baseUrl.trim() : '';
    const providerType = resolveStoredProviderType(entry.providerType, baseUrl);
    instances.push({
      id,
      name,
      providerType,
      apiKey: typeof entry.apiKey === 'string' ? entry.apiKey.trim() : '',
      baseUrl,
      model: typeof entry.model === 'string' ? entry.model.trim() : '',
      ...storedByokConcurrency(entry.concurrency, providerType),
    });
  }
  return instances;
}

export function normalizeMcpServers(raw: unknown): McpServerConfig[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const servers: McpServerConfig[] = [];
  for (const item of raw) {
    const entry = (item && typeof item === 'object') ? (item as Partial<McpServerConfig>) : {};
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const url = typeof entry.url === 'string' ? currentMcpUrl(entry.url.trim()) : '';
    if (!id || !url || seen.has(id) || !/^https:\/\//i.test(url)) continue;
    seen.add(id);
    const headerName = typeof entry.headerName === 'string' && entry.headerName.trim() ? entry.headerName.trim() : undefined;
    const commandName = slugifyCommandName(typeof entry.commandName === 'string' ? entry.commandName : '');
    servers.push({
      id,
      name: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : url,
      url,
      enabled: entry.enabled !== false,
      agentEnabled: entry.agentEnabled !== false,
      autoApproveWrites: entry.autoApproveWrites === true,
      createdAt: typeof entry.createdAt === 'string' && entry.createdAt ? entry.createdAt : new Date().toISOString(),
      ...(headerName ? { headerName } : {}),
      ...(commandName ? { commandName } : {}),
    });
  }
  return servers;
}

export function normalizeByokGroups(raw: unknown): ByokGroup[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const groups: ByokGroup[] = [];
  for (const item of raw) {
    const entry = (item && typeof item === 'object') ? (item as Partial<ByokGroup>) : {};
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const memberSeen = new Set<string>();
    const memberIds: string[] = [];
    if (Array.isArray(entry.memberIds)) {
      for (const rawMember of entry.memberIds) {
        const memberId = typeof rawMember === 'string' ? rawMember.trim() : '';
        if (!memberId || memberSeen.has(memberId)) continue;
        memberSeen.add(memberId);
        memberIds.push(memberId);
      }
    }
    groups.push({ id, name, memberIds });
  }
  return groups;
}

export function normalizeNotifyEvents(raw: unknown): NotifyEventPrefs {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<NotifyEventPrefs>) : {};
  return {
    chatComplete: obj.chatComplete !== false,
    chatFailure: obj.chatFailure !== false,
    flowSuccess: obj.flowSuccess === true,
    flowFailure: obj.flowFailure !== false,
    botRequests: obj.botRequests !== false,
  };
}

export { LEGACY_MAIL_ACCOUNT_ID };

function clampCaptureWidth(raw: unknown): number {
  const value = Math.round(Number(raw));
  if (!Number.isFinite(value)) return DEFAULT_CAPTURE_WIDTH;
  return Math.max(MIN_CAPTURE_WIDTH, Math.min(MAX_CAPTURE_WIDTH, value));
}

export function normalizeCaptureSettings(raw: unknown): CaptureSettings {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<CaptureSettings>) : {};
  const validFormats: CaptureFormat[] = ['png', 'webp', 'pdf'];
  return {
    palette: typeof obj.palette === 'string' && obj.palette ? obj.palette : DEFAULT_CAPTURE_PALETTE,
    backgroundStyle: captureBackgroundStyleOf(obj.backgroundStyle) ?? DEFAULT_CAPTURE_BACKGROUND_STYLE,
    direction: typeof obj.direction === 'string' && obj.direction ? obj.direction : 'se',
    showPrompt: obj.showPrompt !== false,
    showProvider: obj.showProvider !== false,
    showTimestamp: obj.showTimestamp !== false,
    showTokens: obj.showTokens !== false,
    format: validFormats.includes(obj.format as CaptureFormat) ? (obj.format as CaptureFormat) : 'png',
    cardLayout: obj.cardLayout === 'bubble' ? 'bubble' : 'document',
    range: obj.range === 'last' ? 'last' : 'all',
    width: clampCaptureWidth(obj.width),
    margin: clampCaptureMargin(obj.margin),
    cardOpacity: clampCardOpacity(obj.cardOpacity),
    pixelRatio: obj.pixelRatio === 2 ? 2 : 1,
    zip: obj.zip === true,
  };
}

export function normalizeWindowBounds(raw: unknown): WindowBounds | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<WindowBounds>;
  const nums = [obj.x, obj.y, obj.width, obj.height];
  if (!nums.every((value) => typeof value === 'number' && Number.isFinite(value))) return null;
  if ((obj.width as number) < 1 || (obj.height as number) < 1) return null;
  return {
    x: Math.round(obj.x as number),
    y: Math.round(obj.y as number),
    width: Math.round(obj.width as number),
    height: Math.round(obj.height as number),
    maximized: obj.maximized === true,
  };
}

export function normalizeShareSettings(raw: unknown): ShareSettings {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<ShareSettings>) : {};
  const rawUrl = typeof obj.instanceUrl === 'string' ? obj.instanceUrl : '';
  return {
    instanceUrl: normalizeInstanceUrl(rawUrl) ?? DEFAULT_SHARE_INSTANCE,
    expire: SHARE_EXPIRE_VALUES.includes(obj.expire as ShareExpire)
      ? (obj.expire as ShareExpire)
      : '1week',
    burnAfterReading: obj.burnAfterReading === true,
    consentedAt: typeof obj.consentedAt === 'string' ? obj.consentedAt.trim() : '',
    instanceExpires: normalizeExpireCache(obj.instanceExpires),
  };
}

function normalizeExpireCache(raw: unknown): ShareExpireCache | null {
  if (!raw || typeof raw !== 'object') return null;
  const cache = raw as Partial<ShareExpireCache>;
  const url = typeof cache.url === 'string' ? normalizeInstanceUrl(cache.url) : null;
  if (!url) return null;
  const values = normalizeShareExpireList(Array.isArray(cache.values) ? cache.values : []);
  return values.length > 0 ? { url, values } : null;
}

export function normalizeShortcuts(raw: unknown): Record<string, ShortcutOverride> {
  if (!raw || typeof raw !== 'object') return {};
  const known = new Set(SHORTCUTS.filter((s) => s.rebindable).map((s) => s.id as string));
  const out: Record<string, ShortcutOverride> = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!known.has(id)) continue;
    if (!value || typeof value !== 'object') continue;
    const entry = value as { combo?: unknown; off?: unknown };
    if (entry.off === true) out[id] = { combo: '' };
    else if (typeof entry.combo === 'string') out[id] = { combo: canonicalise(entry.combo) };
  }
  return out;
}

export function normalizeQuickExport(raw: unknown): QuickExportSettings {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<QuickExportSettings> & { enabled?: unknown }) : null;
  const validFormats: QuickExportFormat[] = ['png', 'webp', 'pdf', 'text'];
  const storedHotkey = typeof obj?.hotkey === 'string'
    ? obj.hotkey.trim()
    : defaultQuickExportHotkey(process.platform === 'darwin');
  return {
    hotkey: obj?.enabled === false ? '' : storedHotkey,
    format: validFormats.includes(obj?.format as QuickExportFormat) ? (obj!.format as QuickExportFormat) : 'png',
    zip: obj?.zip === true,
  };
}

export { normalizePromptPreferences };
