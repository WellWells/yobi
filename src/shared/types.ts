import { SITE_CONNECTOR_ROWS, bySite } from './siteConnectors';
import type { BrowserSignInIssue, SiteConnectorSite } from './siteConnectors';
import type { StoryStyle } from './storyPrompts';
import type { MapPlaceRef, TurnMeta, TurnShell } from './conversationDoc';
import type { ConversationBusyReason } from './conversationMove';
import type { AuthProvider } from './providers';
import type { TelegramReplyTarget, LineReplyTarget } from './botPlatforms';

export * from './ipcChannels';
export * from './providers';
export * from './byok';
export * from './botPlatforms';
export * from './captureExport';
export * from './flowTypes';
export * from './agentTypes';

export type SiteAccount = 'x' | SiteConnectorSite;
export const SITE_ACCOUNTS: readonly SiteAccount[] = ['x', ...SITE_CONNECTOR_ROWS.map((row) => row.site)];

export const SITE_ACCOUNT_LABELS: Record<SiteAccount, string> = {
  x: 'X',
  ...bySite((row) => row.label),
};

export type SiteAccountIssue = BrowserSignInIssue;

export interface SiteAccountStatus {
  site: SiteAccount;
  loggedIn: boolean;
  profileName?: string;
  issue?: SiteAccountIssue;
}

export interface NetflixBrowserOption {
  value: string;
  label: string;
  icon: string;
  drm: 'yes' | 'opt-in' | 'no';
  custom: boolean;
}

export interface NetflixBrowserList {
  browsers: NetflixBrowserOption[];
  selected: string;
}

export type NetflixBrowserPick =
  | { ok: true; value: string }
  | { ok: false; reason: 'cancelled' | 'notChromium' };

export const BUILTIN_LINE_SERVER_ID = 'builtin-line';

export interface McpServerConfig {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  createdAt: string;
  headerName?: string;
  agentEnabled?: boolean;
  autoApproveWrites?: boolean;
  commandName?: string;
}

export function builtinServerConfig(slug: string, name: string): McpServerConfig {
  return {
    id: `builtin-${slug}`,
    name,
    url: `builtin://${slug}`,
    enabled: true,
    agentEnabled: true,
    autoApproveWrites: false,
    createdAt: new Date(0).toISOString(),
    commandName: slug,
  };
}

export function builtinLineServerConfig(): McpServerConfig {
  return builtinServerConfig('line', 'LINE');
}

export type McpConnectionStatus = 'disconnected' | 'connecting' | 'needs_auth' | 'connected' | 'error';

export interface McpServerView extends McpServerConfig {
  status: McpConnectionStatus;
  toolCount: number;
  authorized: boolean;
  hasToken: boolean;
  error?: string;
  tools: McpToolInfo[];
  connectOnUse?: boolean;
}

export interface McpToolInfo {
  name: string;
  title?: string;
}

export interface McpServerSaveRequest {
  id?: string;
  name?: string;
  url: string;
  token?: string;
  headerName?: string;
  agentEnabled?: boolean;
  autoApproveWrites?: boolean;
  commandName?: string;
}

export interface McpServerActionResult {
  ok: boolean;
  servers: McpServerView[];
  error?: string;
}

export interface PromptAttachment {
  id: string;
  name: string;
  size?: number;
  mimeType: string;
  path: string;
  previewUrl?: string;
}

export const ATTACHMENT_STASH_MAX_BYTES = 25 * 1024 * 1024;

export interface AttachmentStashRequest {
  name: string;
  mimeType: string;
  data: Uint8Array;
}

export interface StashedAttachment {
  path: string;
  name: string;
  size: number;
  mimeType: string;
  preview?: string;
}

export type TurnFileAction = 'open' | 'openWith' | 'copy';

export interface TrackpadGestureEvent {
  phase: 'begin' | 'end';
}

export type ReadingZoomCommand = 'in' | 'out' | 'reset';

export interface TempChatResult {
  content: string;
  again?: true;
}

export interface NotifyEventPrefs {
  chatComplete: boolean;
  chatFailure: boolean;
  flowSuccess: boolean;
  flowFailure: boolean;
  botRequests: boolean;
}

export type MetricDomain = 'chat' | 'agent' | 'flow';
export type MetricOutcome = 'success' | 'failure' | 'timeout';

export interface MetricCounts {
  success: number;
  failure: number;
  timeout: number;
}

export interface TokenCounts {
  input: number;
  output: number;
}

export interface KeyMetrics {
  requests: MetricCounts;
  tokens: TokenCounts;
  cooldowns: number;
  cache: KeyCacheCounts;
}

export interface KeyCacheCounts {
  read: number;
  input: number;
}

export interface KeyTokenUsage extends TokenCounts {
  cachedInput?: number;
}

export interface DomainMetrics {
  runs: MetricCounts;
  requests: MetricCounts;
  tokens: TokenCounts;
  keys: Record<string, KeyMetrics>;
}

export interface DownloadCounts {
  success: number;
  failure: number;
}

export interface DailyMetricCounts {
  chat: DomainMetrics;
  agent: DomainMetrics;
  flow: DomainMetrics;
  tokens: TokenCounts;
  keys: Record<string, KeyMetrics>;
  downloads: Record<string, DownloadCounts>;
}

export interface MetricsSnapshot {
  chat: DomainMetrics;
  agent: DomainMetrics;
  flow: DomainMetrics;
  tokens: TokenCounts;
  keys: Record<string, KeyMetrics>;
  downloads: Record<string, DownloadCounts>;
  daily: Record<string, DailyMetricCounts>;
  since: string;
}

export interface FeedCandidate {
  url: string;
  title: string;
}

export interface ScraperPickRequest {
  url: string;
  target: 'title' | 'link' | 'list';
}

export interface ScraperPickResult {
  selector: string;
  count: number;
  itemSelector: string;
  titleSelector: string;
  linkSelector: string;
}

export interface SelectPathRequest {
  mode?: 'file' | 'folder';
  filters?: { name: string; extensions: string[] }[];
  readContent?: boolean;
}

export interface SelectPathResult {
  path: string;
  content?: string;
}

export type BackupCategoryId = 'config' | 'flows' | 'checkpoints' | 'memory' | 'userMemory' | 'skills' | 'outputs' | 'people' | 'history';

export const BACKUP_CATEGORY_IDS: readonly BackupCategoryId[] = [
  'config',
  'flows',
  'checkpoints',
  'memory',
  'userMemory',
  'skills',
  'outputs',
  'people',
  'history',
] as const;

export interface BackupCategoryInfo {
  id: BackupCategoryId;
  count: number;
  available: boolean;
}

export interface BackupExportResult {
  ok: boolean;
  canceled?: boolean;
  path?: string;
  error?: string;
  unreadable?: string[];
  tooLarge?: BackupCategoryId;
}

export interface BackupInspectItem {
  id: BackupCategoryId;
  incomingCount: number;
  currentCount: number;
}

export interface BackupInspectResult {
  valid: boolean;
  error?: string;
  appVersion?: string;
  createdAt?: string;
  items: BackupInspectItem[];
}

export interface BackupStrandedCategory {
  category: BackupCategoryId;
  folder: string;
}

export interface BackupImportResult {
  ok: boolean;
  restored: BackupCategoryId[];
  failed?: BackupCategoryId[];
  stranded?: BackupStrandedCategory[];
  flowsPaused?: number;
  lostSecrets?: boolean;
  foldersNotWritten?: boolean;
  snapshot?: SettingsSnapshot;
  error?: string;
  unreadable?: string[];
}

export interface RestorePointInfo {
  id: string;
  createdAt: string;
  expiresAt: string;
  categories: BackupCategoryId[];
}

export type AppStatus = 'idle' | 'processing';

export type WorkerAttention = 'idle' | 'login' | 'verification';

export interface AccountStatus {
  provider: AuthProvider;
  loggedIn: boolean;
}

export interface QueueState {
  total: number;
  current: number;
  status: AppStatus;
  items: QueueTaskItem[];
}

export interface QueueTaskItem {
  id: string;
  promptSummary: string;
  status: 'running' | 'queued';
  progress?: string;
  agentRunId?: string;
  clientToken?: string;
  stopBy?: 'cancel' | 'skip';
}

export interface OutputFile {
  name: string;
  path: string;
  timestamp: string;
  preview: string;
  provider?: string;
  turns?: number;
  id?: string;
  notion?: true;
  pinned?: true;
  folder?: string;
  createdAt?: string;
  foundBy?: string;
}

export interface ConversationPinRequest {
  paths: string[];
  pinned: boolean;
}

export interface TrashedConversation {
  trashId: string;
  title: string;
  originalRelativePath: string;
  deletedAt: string;
  expiresAt: string;
}

export interface TrashResult {
  trashIds: string[];
  failed: string[];
  busy: TrashBusyFile[];
}

export interface TrashBusyFile {
  path: string;
  reason: ConversationBusyReason;
}

export interface StartedConversation {
  path: string;
  file: OutputFile;
  content: string;
  files: OutputFile[];
}

export interface ResponseEditRequest {
  filePath: string;
  turnIndex: number;
  expected: string;
  response: string;
  editedAt?: string | null;
}

export type ResponseEditResult =
  | { ok: true; content: string }
  | { ok: false; reason: 'conflict' | 'missing' | 'failed' };

export interface PromptRewindRequest {
  filePath: string;
  turnIndex: number;
  expected: string;
  text: string;
}

export type PromptRewindResult =
  | { ok: true; content: string }
  | { ok: false; reason: 'conflict' | 'missing' | 'failed' };

export interface FailedTurnDropRequest {
  filePath: string;
  turnIndex: number;
  expected: string;
}

export type FailedTurnDropResult =
  | { ok: true; content: string }
  | { ok: false; reason: 'conflict' | 'missing' | 'failed' };

export interface ConversationImportResult {
  imported: string[];
  existing: string[];
  skipped: number;
  failed: number;
  files: OutputFile[];
}

export type SecretScope = 'telegram' | 'line' | 'discord' | 'slack' | 'smtp' | 'byok' | 'mcp' | 'dataKey' | 'calendar';

export const SECRET_SCOPE_META: Record<SecretScope, { category: string; labelKey: string }> = {
  telegram: { category: 'bots', labelKey: 'secret.scope.telegram' },
  line: { category: 'bots', labelKey: 'secret.scope.line' },
  discord: { category: 'bots', labelKey: 'secret.scope.discord' },
  slack: { category: 'bots', labelKey: 'secret.scope.slack' },
  smtp: { category: 'flow', labelKey: 'secret.scope.smtp' },
  byok: { category: 'accounts', labelKey: 'secret.scope.byok' },
  mcp: { category: 'connectors', labelKey: 'secret.scope.mcp' },
  dataKey: { category: 'flow', labelKey: 'secret.scope.dataKey' },
  calendar: { category: 'connectors', labelKey: 'secret.scope.calendar' },
} as const;

export interface SecretFailure {
  scope: SecretScope;
  id: string;
  field: string;
  label: string;
}

export type SecretKeyState = 'intact' | 'rotated' | 'unknown';

export interface SecretHealth {
  keyState: SecretKeyState;
  encryptionAvailable: boolean;
  failures: SecretFailure[];
}

export interface SecretTarget {
  scope: SecretScope;
  id: string;
  field: string;
}

export type ComposerEditorEvent =
  | { kind: 'saved'; text: string }
  | { kind: 'closed'; text: string | null }
  | { kind: 'failed'; detail: string };

export type ComposerEditorEventPayload = ComposerEditorEvent & { id: string };

export type ExternalEditorChoice = string;

export interface ExternalEditorSettings {
  choice: ExternalEditorChoice;
  command: string;
  editors: { id: string; label: string }[];
  autoName: string | null;
}

export interface UiNotificationPayload {
  title: string;
  body: string;
  level?: 'success' | 'info' | 'warning' | 'error';
  action?: {
    id: 'open-worker-window' | 'open-secret-settings' | 'open-site-verification' | 'open-bot-settings' | 'open-connector-settings' | 'open-device-settings';
    label: string;
    site?: string;
  };
}

export interface UpdateAvailablePayload {
  version: string;
  releaseUrl: string;
  autoDownload: boolean;
}

export type UpdateSource = 'store' | 'github';

export interface MailAccountView {
  id: string;
  user: string;
  auth: 'password' | 'microsoft';
  host: string;
  port: number;
  hasPassword: boolean;
  imapHost: string;
  imapPort: number;
  readHost: string;
}

export interface EmailSettingsSnapshot {
  accounts: MailAccountView[];
  defaultId: string;
}

export interface DataKeyStatus {
  hasKey: boolean;
  preview: string;
}

export const DATA_KEY_MOENV = 'moenv';

export const DATA_KEY_TDX_ID = 'tdx.clientId';
export const DATA_KEY_TDX_SECRET = 'tdx.clientSecret';

export const DATA_KEY_LINE_DB = 'line.dbKey';

export interface MailAccountInput {
  id: string;
  user: string;
  password: string;
  host: string;
  port: number;
  imapHost: string;
  imapPort: number;
}

export type MailAccountSaveResult =
  | { ok: true }
  | { ok: false; stage: 'input' | 'smtp' | 'imap'; errorKey: string; vars: Record<string, string> };

export interface Task {
  id: string;
  prompt: string;
  displayPrompt?: string;
  instruction?: string;
  targetUrl?: string;
  title?: string;
  source?: 'hotkey' | 'ui' | 'telegram' | 'line';
  replyTarget?: TelegramReplyTarget;
  lineReplyTarget?: LineReplyTarget;
  attachments?: string[];
  ephemeralAttachments?: boolean;
  uploadFallback?: boolean;
  requesterName?: string;
  conversationPath?: string;
  temporaryChat?: boolean;
  placeholderTitle?: string;
  sendId?: string;
  sessionKey?: string;
  sessionConversation?: number;
  fileLabel?: string;
  external?: boolean;
  mapPlace?: MapPlaceRef;
  placePhotos?: string[];
  clipboardFingerprint?: string;
  providerPinned?: true;
  shell?: TurnShell;
}

export interface PromptTriggerOptions {
  prompt: string;
  targetUrl?: string;
  attachments?: string[];
  attachmentsIfThere?: boolean;
  conversationPath?: string;
  sendId?: string;
}

export interface ChatTurnEvent {
  sendId: string;
  conversationPath: string;
  phase: 'done' | 'error';
  prompt?: string;
  response?: string;
  meta?: TurnMeta;
  error?: string;
  kept?: true;
  stopped?: true;
}

export interface ShellInfo {
  shell: string;
  folder: string;
}

export interface ShellRunRequest {
  command: string;
  targetUrl: string;
  sendId: string;
  conversationPath?: string;
}

export type ShellRunReply = { ok: true } | { ok: false; error: string };

export interface ShellOutputEvent {
  sendId: string;
  text: string;
  done: boolean;
  shell: string;
  folder: string;
  exitCode?: number | null;
  stopped?: boolean;
}

export {
  SHARE_EXPIRE_VALUES, DEFAULT_SHARE_INSTANCE, DEFAULT_INSTANCE_EXPIRES,
  clampShareExpire, isShareExpire, normalizeShareExpireList, resolveShareExpires,
} from './shareExpire';
export type { ShareExpire, ShareExpireCache } from './shareExpire';

export function defaultQuickExportHotkey(isMac: boolean): string {
  return isMac ? 'Command+Ctrl+H' : 'Alt+H';
}

export function defaultMainHotkey(isMac: boolean): string {
  return isMac ? 'Command+Ctrl+G' : 'Alt+G';
}

export function defaultRegionHotkey(isMac: boolean): string {
  return isMac ? 'Command+Ctrl+J' : 'Alt+J';
}

export type HotkeyBindResult = 'ok' | 'conflict' | 'taken';

export const BUILTIN_NEW_COMMAND = 'new';
export const BUILTIN_NEW_FLOW_ID = '__builtin:new__';
export const BUILTIN_NEW_ALIAS = 'clear';

export const BUILTIN_STOP_COMMAND = 'stop';

export const BOT_OWN_COMMANDS: readonly string[] = [BUILTIN_NEW_COMMAND, BUILTIN_STOP_COMMAND, 'help'];

export const BUILTIN_CHAT_COMMAND = 'chat';
export const BUILTIN_CHAT_FLOW_ID = '__builtin:chat__';

export const BUILTIN_MODEL_COMMAND = 'model';
export const BUILTIN_MODEL_FLOW_ID = '__builtin:model__';

export const BUILTIN_RECAP_COMMAND = 'recap';
export const BUILTIN_RECAP_FLOW_ID = '__builtin:recap__';

export const BUILTIN_SEARCH_COMMAND = 'search';
export const BUILTIN_SEARCH_FLOW_ID = '__builtin:search__';

export const BUILTIN_QUICKSEARCH_COMMAND = 'quicksearch';
export const BUILTIN_QUICKSEARCH_FLOW_ID = '__builtin:quicksearch__';

export type SearchMode = 'standard' | 'quick' | 'deep';

export interface SearchCommandResult {
  success: boolean;
  error?: string;
  filePath?: string;
}

export const BUILTIN_AGENT_COMMAND = 'agent';
export const BUILTIN_AGENT_FLOW_ID = '__builtin:agent__';

export type PromptTone = 'default' | 'professional' | 'casual' | 'direct';
export type PromptLength = 'auto' | 'concise' | 'detailed';

export interface PromptPreferences {
  tone: PromptTone;
  length: PromptLength;
  customInstructions: string;
  nickname?: string;
}

export interface LinkAnalysisPreferences {
  mapsTargetUrl: string;
  articleTargetUrl: string;
  mapsPrompt: string;
  mapsPhotos: boolean;
  mapsPhotoCount: number;
  mapsPhotosHd: boolean;
  stickerEmojiTargetUrl: string;
}

export const ANALYSIS_TARGET_FIELDS = ['mapsTargetUrl', 'articleTargetUrl', 'stickerEmojiTargetUrl'] as const;

export const MAPS_PHOTO_COUNT_MAX = 10;
export const MAPS_PHOTO_STANDARD_SIDE = 1_600;

export const DEFAULT_LINK_ANALYSIS: LinkAnalysisPreferences = {
  mapsTargetUrl: '', articleTargetUrl: '', stickerEmojiTargetUrl: '', mapsPrompt: '',
  mapsPhotos: true, mapsPhotoCount: MAPS_PHOTO_COUNT_MAX, mapsPhotosHd: false,
};

export function normalizeMapsPhotoCount(raw: unknown): number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= MAPS_PHOTO_COUNT_MAX
    ? raw
    : DEFAULT_LINK_ANALYSIS.mapsPhotoCount;
}

export interface SettingsSnapshot {
  hotkey: string;
  regionHotkey: string;
  shortcuts: Record<string, { combo?: string }>;
  locale: string;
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
  responseTimeout: number;
  closeToTray: boolean;
  launchAtStartup: boolean;
}
