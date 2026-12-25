import { DEFAULT_AGENT_ACCESS } from '../shared/agentAccess';
import { DEFAULT_YOBI_API_CONFIG, type YobiApiConfig } from '../shared/yobiApi';
import type { Person } from '../shared/people';
import type { AgentAccess } from '../shared/agentAccess';
import { PROVIDER_URLS } from '../shared/types';
import { DEFAULT_CAPTURE_MARGIN, DEFAULT_CAPTURE_WIDTH, DEFAULT_CARD_OPACITY, defaultMainHotkey, defaultQuickExportHotkey, defaultRegionHotkey } from '../shared/types';
import { DEFAULT_LINK_ANALYSIS, DEFAULT_SHARE_INSTANCE } from '../shared/types';
import { DEFAULT_CAPTURE_BACKGROUND_STYLE, DEFAULT_CAPTURE_PALETTE } from '../shared/capturePalettes';
import { DEFAULT_AGENT_ASK_TTL_MINUTES } from '../shared/types';
import { bySiteFlag } from '../shared/siteConnectors';
import type { SiteConnectorFlag } from '../shared/siteConnectors';
import type { ShortcutOverride } from '../shared/shortcuts';
import type { MailAuthKind } from '../shared/microsoftMail';
import { EMPTY_GEMINI_CHOICE } from '../shared/geminiModels';
import { EMPTY_PERPLEXITY_CHOICE } from '../shared/perplexityModels';
import type { PerplexityModelCatalog, PerplexityModelChoice } from '../shared/perplexityModels';
import type { GeminiModelCatalog, GeminiModelChoice } from '../shared/geminiModels';
import { EMPTY_CLAUDE_CHOICE } from '../shared/claudeModels';
import type { ClaudeModelCatalog, ClaudeModelChoice } from '../shared/claudeModels';
import { EMPTY_CHATGPT_CHOICE } from '../shared/chatgptModels';
import type { ChatgptModelCatalog, ChatgptModelChoice } from '../shared/chatgptModels';
import { BOT_PERMISSIONS_VERSION } from '../shared/botPermissions';
import type { BotGrant, BotGroupGrant } from '../shared/botPermissions';
import type { ReadingFont } from '../shared/readingPrefs';
import type { LineAccountsConfig } from '../shared/lineAccountsConfig';
import type { SidebarViewPrefs } from '../shared/sidebarView';
import { DEFAULT_BOT_DOWNLOAD_CAP, DEFAULT_DOWNLOADS_KEEP } from '../shared/downloads';
import type { BotDownloadCap, DownloadsKeep } from '../shared/downloads';
import { DEFAULT_STORY_STYLE } from '../shared/storyPrompts';
import type { StoryStyle } from '../shared/storyPrompts';
import type { TrustedCommand } from '../shared/trustedCommands';
import { DEFAULT_NETFLIX_BROWSER, type NetflixBrowserState } from './netflix/netflixBrowserState';
import type { LinkRecognitionPrefs } from '../shared/linkRecognition';
import type { LinkAnalysisPreferences } from '../shared/types';
import type { KnowledgeBase } from '../shared/knowledgeBase';
import type { BotBuiltinCommands, BotByokCommands, BotLlmDirectConfig, BotProviderCommand, ByokGroup, ByokProviderType, CaptureFormat, CaptureRange, CaptureSettings, CardLayout, QuickExportSettings, LinePairingState, McpServerConfig, NotifyEventPrefs, PromptPreferences, Provider, ShareSettings, TelegramChannel, TelegramPairingState } from '../shared/types';

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
}

type SiteConnectorFlags = Record<SiteConnectorFlag, boolean>;

export interface Config extends SiteConnectorFlags {
  targetUrl: string;
  flowGenerateUrl: string;
  memoryCurateUrl: string;
  flowSortUrl: string;
  writingToolsUrl: string;
  skillAuthorUrl: string;
  externalEditor: string;
  externalEditorCommand: string;
  hotkey: string;
  regionHotkey: string;
  shortcuts: Record<string, ShortcutOverride>;
  responseTimeout: number;
  byokContextBudgetChars: number;
  locale: string;
  localeSetByUser: boolean;
  theme: string;
  syncSystemLanguageToModel: boolean;
  notifyOnComplete: boolean;
  notifyEvents: NotifyEventPrefs;
  metricsEnabled: boolean;
  oneShotTemporaryChat: boolean;
  providerFallback: boolean;
  promptPreferences: PromptPreferences;
  linkAnalysis: LinkAnalysisPreferences;
  youtubePrompt: string;
  storyStyle: StoryStyle;
  providerCommands: Record<Provider, BotProviderCommand>;
  builtinCommands: BotBuiltinCommands;
  botByokCommands: BotByokCommands;
  telegram: TelegramConfig;
  line: LineConfig;
  discord: DiscordConfig;
  slack: SlackConfig;
  lineSelf: LineSelfConfig;
  lineAccounts: LineAccountsConfig;
  mailAccounts: MailAccountConfig[];
  mailDefaultId: string;
  byokInstances: ByokInstance[];
  byokGroups: ByokGroup[];
  mcpServers: McpServerConfig[];
  knowledgeBases: KnowledgeBase[];
  mailEnabled: boolean;
  calendarEnabled: boolean;
  lineReaderEnabled: boolean;
  thunderbirdEnabled: boolean;
  xConnectorEnabled: boolean;
  taiwanRailEnabled: boolean | null;
  pttConnectorEnabled: boolean | null;
  taiwanLawEnabled: boolean;
  taiwanStockEnabled: boolean | null;
  taiwanLifeEnabled: boolean | null;
  taiwanCompanyEnabled: boolean;
  yahooRealtimeEnabled: boolean;
  lyricsConnectorEnabled: boolean;
  mapsConnectorEnabled: boolean;
  youtubeConnectorEnabled: boolean;
  translateConnectorEnabled: boolean;
  pageConnectorEnabled: boolean;
  officeConnectorEnabled: boolean;
  yobiConnectorEnabled: boolean;
  linkRecognition: LinkRecognitionPrefs;
  hiddenProviders: Provider[];
  hiddenByokIds: string[];
  hiddenByokGroupIds: string[];
  geminiModel: GeminiModelChoice;
  geminiModelCatalog: GeminiModelCatalog | null;
  claudeModel: ClaudeModelChoice;
  claudeModelCatalog: ClaudeModelCatalog | null;
  chatgptModel: ChatgptModelChoice;
  chatgptModelCatalog: ChatgptModelCatalog | null;
  perplexityModel: PerplexityModelChoice;
  perplexityModelCatalog: PerplexityModelCatalog | null;
  closeToTray: boolean;
  closeActionDecided: boolean;
  launchAtStartup: boolean;
  layoutMode: 'stacked' | 'side-by-side';
  markdownZoom: number;
  readingFont: ReadingFont;
  readingFullWidth: boolean;
  sidebarView: SidebarViewPrefs;
  showTokenUsage: boolean;
  showRecap: boolean;
  backdropMotion: boolean;
  windowBounds: WindowBounds | null;
  captureSettings: CaptureSettings;
  quickExport: QuickExportSettings;
  share: ShareSettings;
  downloadsKeep: DownloadsKeep;
  botDownloadCap: BotDownloadCap;
  botDownloadCaps: Record<string, BotDownloadCap>;
  agentTrustedCommands: TrustedCommand[];
  agentAccess: AgentAccess;
  netflixBrowser: NetflixBrowserState;
  yobiApi: YobiApiConfig;
  people: Person[];
}

export interface ByokInstance {
  id: string;
  name: string;
  providerType: ByokProviderType;
  apiKey: string;
  baseUrl: string;
  model: string;
  concurrency?: number;
}

export interface BotAccessConfig {
  enabled: boolean;
  llmDirect: BotLlmDirectConfig;
  pairing: { pairedUsers: Array<{ userId: string | number }> };
  permissions: Record<string, BotGrant[]>;
  permissionsVersion?: number;
  defaultGrants: BotGrant[];
  groupPermissions: Record<string, BotGroupGrant[]>;
  blockedUsers: string[];
}

export interface TelegramConfig extends BotAccessConfig {
  enabled: boolean;
  botToken: string;
  apiId: number;
  apiHash: string;
  allowGroupCommands: boolean;
  replaceLinkMessage: boolean;
  adminUserIds: number[];
  llmDirect: BotLlmDirectConfig;
  pairing: TelegramPairingState;
  channels: TelegramChannel[];
  permissions: Record<string, BotGrant[]>;
  permissionsVersion?: number;
  defaultGrants: BotGrant[];
  groupPermissions: Record<string, BotGroupGrant[]>;
  blockedUsers: string[];
}

export interface LineConfig extends BotAccessConfig {
  enabled: boolean;
  channelAccessToken: string;
  channelSecret: string;
  port: number;
  llmDirect: BotLlmDirectConfig;
  pairing: LinePairingState;
  permissions: Record<string, BotGrant[]>;
  permissionsVersion?: number;
  defaultGrants: BotGrant[];
  groupPermissions: Record<string, BotGroupGrant[]>;
  blockedUsers: string[];
}

export interface SocketBotConfig extends BotAccessConfig {
  pairing: LinePairingState;
}

export interface DiscordConfig extends SocketBotConfig {
  botToken: string;
}

export interface SlackConfig extends SocketBotConfig {
  botToken: string;
  appToken: string;
}

export type LineSelfConfig = SocketBotConfig;

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  password: string;
}

export interface ImapConfig {
  host: string;
  port: number;
}

export interface MailAccountConfig {
  id: string;
  address: string;
  auth: MailAuthKind;
  password: string;
  smtp: { host: string; port: number };
  imap: ImapConfig;
}

export interface StoredTelegramConfig extends Omit<TelegramConfig, 'botToken' | 'apiHash'> {
  botTokenEncrypted: string;
  apiHashEncrypted: string;
}
export interface StoredLineConfig extends Omit<LineConfig, 'channelAccessToken' | 'channelSecret'> {
  channelAccessTokenEncrypted: string;
  channelSecretEncrypted: string;
}
export interface StoredDiscordConfig extends Omit<DiscordConfig, 'botToken'> {
  botTokenEncrypted: string;
}
export interface StoredSlackConfig extends Omit<SlackConfig, 'botToken' | 'appToken'> {
  botTokenEncrypted: string;
  appTokenEncrypted: string;
}
export interface StoredSmtpConfig extends Omit<SmtpConfig, 'password'> {
  passwordEncrypted: string;
}
export interface StoredByokInstance extends Omit<ByokInstance, 'apiKey'> {
  apiKeyEncrypted: string;
}
export interface StoredMailAccount extends Omit<MailAccountConfig, 'password'> {
  passwordEncrypted: string;
}
export type StoredConfig = Omit<Config, 'telegram' | 'line' | 'discord' | 'slack' | 'byokInstances' | 'mailAccounts'> & {
  telegram: StoredTelegramConfig;
  line: StoredLineConfig;
  discord: StoredDiscordConfig;
  slack: StoredSlackConfig;
  byokInstances: StoredByokInstance[];
  mailAccounts: StoredMailAccount[];
  smtp?: StoredSmtpConfig;
  imap?: ImapConfig;
};

export const defaultStored: StoredConfig = {
  targetUrl: PROVIDER_URLS.gemini,
  linkAnalysis: { ...DEFAULT_LINK_ANALYSIS },
  flowGenerateUrl: '',
  memoryCurateUrl: '',
  flowSortUrl: '',
  writingToolsUrl: '',
  skillAuthorUrl: '',
  externalEditor: '',
  externalEditorCommand: '',
  hotkey: defaultMainHotkey(process.platform === 'darwin'),
  regionHotkey: defaultRegionHotkey(process.platform === 'darwin'),
  shortcuts: {},
  responseTimeout: 120_000,
  byokContextBudgetChars: 32_000,
  locale: 'en-US',
  localeSetByUser: false,
  theme: 'auto',
  syncSystemLanguageToModel: true,
  notifyOnComplete: true,
  notifyEvents: {
    chatComplete: true,
    chatFailure: true,
    flowSuccess: false,
    flowFailure: true,
    botRequests: true,
  },
  metricsEnabled: true,
  oneShotTemporaryChat: true,
  providerFallback: true,
  closeToTray: false,
  closeActionDecided: false,
  launchAtStartup: false,
  layoutMode: 'stacked',
  markdownZoom: 100,
  readingFont: 'default',
  readingFullWidth: false,
  sidebarView: { sort: 'activity', groupByDate: true },
  showTokenUsage: true,
  showRecap: true,
  backdropMotion: true,
  windowBounds: null,
  captureSettings: {
    palette: DEFAULT_CAPTURE_PALETTE,
    backgroundStyle: DEFAULT_CAPTURE_BACKGROUND_STYLE,
    direction: 'se',
    showPrompt: true,
    showProvider: true,
    showTimestamp: true,
    showTokens: true,
    format: 'png' as CaptureFormat,
    cardLayout: 'document' as CardLayout,
    range: 'all' as CaptureRange,
    width: DEFAULT_CAPTURE_WIDTH,
    margin: DEFAULT_CAPTURE_MARGIN,
    cardOpacity: DEFAULT_CARD_OPACITY,
    pixelRatio: 1,
    zip: false,
  },
  share: {
    instanceUrl: DEFAULT_SHARE_INSTANCE,
    expire: '1week',
    burnAfterReading: false,
    consentedAt: '',
    instanceExpires: null,
  },
  quickExport: {
    hotkey: defaultQuickExportHotkey(process.platform === 'darwin'),
    format: 'png' as CaptureFormat,
    zip: false,
  },
  youtubePrompt: '',
  storyStyle: DEFAULT_STORY_STYLE,
  promptPreferences: {
    tone: 'default',
    length: 'auto',
    customInstructions: '',
    nickname: '',
  },
  providerCommands: {
    chatgpt: { enabled: true, command: '' },
    claude: { enabled: true, command: '' },
    gemini: { enabled: true, command: '' },
    perplexity: { enabled: true, command: '' },
    deepseek: { enabled: true, command: '' },
  },
  builtinCommands: {
    search: { enabled: true, command: '', targetUrl: '' },
    askTtlMinutes: DEFAULT_AGENT_ASK_TTL_MINUTES,
    imageToolsEnabled: true,
    imageCompression: 'optimized',
  },
  botByokCommands: {},
  telegram: {
    enabled: false,
    botTokenEncrypted: '',
    apiId: 0,
    apiHashEncrypted: '',
    allowGroupCommands: false,
    replaceLinkMessage: true,
    adminUserIds: [],
    llmDirect: { targetUrl: '' },
    pairing: { pendingCodes: [], pairedUsers: [] },
    channels: [],
    permissions: {},
    permissionsVersion: BOT_PERMISSIONS_VERSION,
    defaultGrants: [],
    groupPermissions: {},
    blockedUsers: [],
  },
  line: {
    enabled: false,
    channelAccessTokenEncrypted: '',
    channelSecretEncrypted: '',
    port: 3007,
    llmDirect: { targetUrl: '' },
    pairing: { pendingCodes: [], pairedUsers: [] },
    permissions: {},
    permissionsVersion: BOT_PERMISSIONS_VERSION,
    defaultGrants: [],
    groupPermissions: {},
    blockedUsers: [],
  },
  discord: {
    enabled: false,
    botTokenEncrypted: '',
    llmDirect: { targetUrl: '' },
    pairing: { pendingCodes: [], pairedUsers: [] },
    permissions: {},
    permissionsVersion: BOT_PERMISSIONS_VERSION,
    defaultGrants: [],
    groupPermissions: {},
    blockedUsers: [],
  },
  slack: {
    enabled: false,
    botTokenEncrypted: '',
    appTokenEncrypted: '',
    llmDirect: { targetUrl: '' },
    pairing: { pendingCodes: [], pairedUsers: [] },
    permissions: {},
    permissionsVersion: BOT_PERMISSIONS_VERSION,
    defaultGrants: [],
    groupPermissions: {},
    blockedUsers: [],
  },
  lineSelf: {
    enabled: false,
    llmDirect: { targetUrl: '' },
    pairing: { pendingCodes: [], pairedUsers: [] },
    permissions: {},
    permissionsVersion: BOT_PERMISSIONS_VERSION,
    defaultGrants: [],
    groupPermissions: {},
    blockedUsers: [],
  },
  lineAccounts: { scope: 'all', bot: {} },
  mailAccounts: [],
  mailDefaultId: '',
  byokInstances: [],
  byokGroups: [],
  mcpServers: [],
  knowledgeBases: [],
  mailEnabled: false,
  calendarEnabled: false,
  lineReaderEnabled: false,
  thunderbirdEnabled: false,
  xConnectorEnabled: false,
  taiwanRailEnabled: null,
  pttConnectorEnabled: null,
  taiwanLawEnabled: false,
  taiwanStockEnabled: null,
  taiwanLifeEnabled: null,
  taiwanCompanyEnabled: false,
  yahooRealtimeEnabled: false,
  lyricsConnectorEnabled: true,
  mapsConnectorEnabled: true,
  youtubeConnectorEnabled: true,
  translateConnectorEnabled: true,
  pageConnectorEnabled: true,
  officeConnectorEnabled: false,
  yobiConnectorEnabled: true,
  linkRecognition: {},
  ...bySiteFlag(() => false),
  hiddenProviders: [],
  hiddenByokIds: [],
  hiddenByokGroupIds: [],
  geminiModel: EMPTY_GEMINI_CHOICE,
  geminiModelCatalog: null,
  claudeModel: EMPTY_CLAUDE_CHOICE,
  claudeModelCatalog: null,
  chatgptModel: EMPTY_CHATGPT_CHOICE,
  chatgptModelCatalog: null,
  perplexityModel: EMPTY_PERPLEXITY_CHOICE,
  perplexityModelCatalog: null,
  downloadsKeep: DEFAULT_DOWNLOADS_KEEP,
  botDownloadCap: DEFAULT_BOT_DOWNLOAD_CAP,
  botDownloadCaps: {},
  agentTrustedCommands: [],
  agentAccess: DEFAULT_AGENT_ACCESS,
  netflixBrowser: DEFAULT_NETFLIX_BROWSER,
  yobiApi: DEFAULT_YOBI_API_CONFIG,
  people: [],
};
