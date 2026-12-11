import { fillTemplate } from './fillTemplate';
import { SHARE_EXPIRE_VALUES } from './shareExpire';
import { CAPTURE_PALETTES, captureBackgroundStyleOf } from './capturePalettes';
import type { CaptureBackgroundStyle } from './capturePalettes';
import { SITE_CONNECTOR_ROWS, bySite } from './siteConnectors';
import type { BrowserSignInIssue, SiteConnectorSite } from './siteConnectors';
import type { StoryStyle } from './storyPrompts';
import type { ShareExpire, ShareExpireCache } from './shareExpire';
import type { MapPlaceRef, TurnMeta, TurnShell } from './conversationDoc';
import type { TokenUsage } from './tokenEstimate';
import type { Theme } from './themes';
import type { FlowStepColor } from './flowStepColor';
import type { BotGrant, BotGroupGrant } from './botPermissions';
import type { ResearchProgress } from './researchProgress';
import type { MarkdownLabels } from './markdownLabels';
import type { TelegramLargeUploadSnapshot } from './telegramUpload';
import type { ConversationBusyReason } from './conversationMove';
import type { PlaceAction } from './placeLine';

export const PROVIDER_URLS = {
  gemini: 'https://gemini.google.com/',
  claude: 'https://claude.ai/new',
  chatgpt: 'https://chatgpt.com/',
  perplexity: 'https://www.perplexity.ai/',
  deepseek: 'https://chat.deepseek.com/',
} as const;

export type Provider = keyof typeof PROVIDER_URLS;

export const PROVIDER_LABELS: Record<Provider, string> = {
  gemini: 'Gemini',
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  deepseek: 'DeepSeek',
} as const;

export const PROVIDERS = ['gemini', 'claude', 'chatgpt', 'perplexity', 'deepseek'] as const;

export const AUTH_PROVIDERS = ['gemini', 'claude', 'chatgpt', 'perplexity', 'deepseek'] as const;
export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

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

export const LOGIN_REQUIRED_PROVIDERS = ['claude', 'chatgpt', 'deepseek'] as const;
export type LoginRequiredProvider = (typeof LOGIN_REQUIRED_PROVIDERS)[number];

export function loginRequiredProviderForUrl(url: string): LoginRequiredProvider | null {
  return LOGIN_REQUIRED_PROVIDERS.find((provider) => PROVIDER_URLS[provider] === url) ?? null;
}

export const DEFAULT_PROVIDER_COMMANDS: Record<Provider, string> = {
  chatgpt: 'gpt',
  claude: 'claude',
  gemini: 'gemini',
  perplexity: 'pplx',
  deepseek: 'deepseek',
} as const;

export const BOT_COMMAND_RE = /^[a-z][a-z0-9_]{0,31}$/;

export const BOT_BUILTIN_COMMAND_KEYS = ['search'] as const;
export type BotBuiltinCommandKey = (typeof BOT_BUILTIN_COMMAND_KEYS)[number];

export type BotRunKind = 'agent' | BotBuiltinCommandKey;

export const DEFAULT_BUILTIN_COMMANDS: Record<BotBuiltinCommandKey, string> = {
  search: 'search',
} as const;

export const DEFAULT_AGENT_ASK_TTL_MINUTES = 5;
export const AGENT_ASK_TTL_MIN_MINUTES = 1;
export const AGENT_ASK_TTL_MAX_MINUTES = 5;

export function providerFromUrl(url: string): Provider {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host.includes('perplexity.ai')) return 'perplexity';
    if (host.includes('chatgpt.com') || host.includes('chat.openai.com')) return 'chatgpt';
    if (host === 'claude.ai' || host.endsWith('.claude.ai')) return 'claude';
    if (host === 'chat.deepseek.com') return 'deepseek';
  } catch {
  }
  return 'gemini';
}

const BUILTIN_PROVIDER_URLS: readonly string[] = Object.values(PROVIDER_URLS);

export function canonicalProviderUrl(url: string): string {
  const bare = url.replace(/\/+$/, '');
  return BUILTIN_PROVIDER_URLS.find((known) => known.replace(/\/+$/, '') === bare) ?? url;
}

export function migrateRemovedTargetUrl(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === 'duck.ai' || host.endsWith('.duck.ai')) return PROVIDER_URLS.gemini;
  } catch {
  }
  return url;
}

export const BYOK_PROVIDER_TYPES = [
  'openai',
  'anthropic',
  'gemini',
  'openrouter',
  'deepseek',
  'xai',
  'groq',
  'mistral',
  'perplexity',
  'qwen',
  'moonshot',
  'cerebras',
  'minimax',
  'zai',
  'custom',
] as const;
export type ByokProviderType = (typeof BYOK_PROVIDER_TYPES)[number];

export const BYOK_PROVIDER_TYPE_LABELS: Record<ByokProviderType, string> = {
  openai: 'ChatGPT (OpenAI)',
  anthropic: 'Claude (Anthropic)',
  gemini: 'Gemini (Google)',
  openrouter: 'OpenRouter',
  deepseek: 'DeepSeek',
  xai: 'Grok (xAI)',
  groq: 'Groq',
  mistral: 'Mistral',
  perplexity: 'Perplexity',
  qwen: 'Qwen (DashScope)',
  moonshot: 'Kimi (Moonshot)',
  cerebras: 'Cerebras',
  minimax: 'MiniMax',
  zai: 'GLM (Z.ai)',
  custom: 'OpenAI-compatible',
} as const;

export const BYOK_DEFAULT_BASE_URLS: Record<ByokProviderType, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  openrouter: 'https://openrouter.ai/api/v1',
  deepseek: 'https://api.deepseek.com/v1',
  xai: 'https://api.x.ai/v1',
  groq: 'https://api.groq.com/openai/v1',
  mistral: 'https://api.mistral.ai/v1',
  perplexity: 'https://api.perplexity.ai',
  qwen: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  moonshot: 'https://api.moonshot.ai/v1',
  cerebras: 'https://api.cerebras.ai/v1',
  minimax: 'https://api.minimax.io/v1',
  zai: 'https://api.z.ai/api/paas/v4',
  custom: '',
} as const;

export const BYOK_MODEL_EXAMPLES: Record<ByokProviderType, string> = {
  openai: 'gpt-5.6-luna',
  anthropic: 'claude-opus-4-8',
  gemini: 'models/gemini-3.1-flash-lite',
  openrouter: 'anthropic/claude-sonnet-5',
  deepseek: 'deepseek-flash',
  xai: 'grok-4.5',
  groq: 'llama-3.3-70b-versatile',
  mistral: 'mistral-large-latest',
  perplexity: 'sonar-pro',
  qwen: 'qwen-plus',
  moonshot: 'kimi-k2-0905-preview',
  cerebras: 'llama-3.3-70b',
  minimax: 'MiniMax-M3',
  zai: 'glm-5.3',
  custom: '',
} as const;

export function detectByokProviderType(baseUrl: string): ByokProviderType {
  const trimmed = baseUrl.trim().replace(/\/+$/, '').toLowerCase();
  if (!trimmed) return 'custom';
  for (const type of BYOK_PROVIDER_TYPES) {
    const known = BYOK_DEFAULT_BASE_URLS[type];
    if (known && trimmed === known.toLowerCase()) return type;
  }
  return 'custom';
}

const BYOK_IMAGE_PROVIDER_TYPES: ReadonlySet<ByokProviderType> = new Set([
  'openai', 'anthropic', 'gemini', 'xai', 'openrouter',
]);

export function byokTypeTakesImages(type: ByokProviderType): boolean {
  return BYOK_IMAGE_PROVIDER_TYPES.has(type);
}

export const BYOK_CONCURRENCY_MIN = 1;
export const BYOK_CONCURRENCY_MAX = 8;

const BYOK_PAID_ONLY_PROVIDER_TYPES: ReadonlySet<ByokProviderType> = new Set(['openai', 'anthropic']);

export function defaultByokConcurrency(type: ByokProviderType): number {
  return BYOK_PAID_ONLY_PROVIDER_TYPES.has(type) ? 3 : 1;
}

export function clampByokConcurrency(raw: unknown): number | null {
  const value = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  return Math.min(BYOK_CONCURRENCY_MAX, Math.max(BYOK_CONCURRENCY_MIN, value));
}

export function resolveByokConcurrency(stored: unknown, type: ByokProviderType): number {
  return clampByokConcurrency(stored) ?? defaultByokConcurrency(type);
}

export const BYOK_IMAGE_PROVIDER_LABELS = BYOK_PROVIDER_TYPES
  .filter(byokTypeTakesImages)
  .map((type) => BYOK_PROVIDER_TYPE_LABELS[type])
  .join(' / ');

export const BYOK_IMAGE_MAX_FILES = 5;

export function isGeminiApiBaseUrl(baseUrl: string): boolean {
  try {
    return new URL(baseUrl.trim()).hostname.toLowerCase() === new URL(BYOK_DEFAULT_BASE_URLS.gemini).hostname;
  } catch {
    return false;
  }
}

const BYOK_URL_PREFIX = 'byok://';

export function buildByokUrl(instanceId: string): string {
  return `${BYOK_URL_PREFIX}${instanceId}/`;
}

export function isByokUrl(url: string): boolean {
  return url.trim().toLowerCase().startsWith(BYOK_URL_PREFIX);
}

export function byokIdFromUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed.toLowerCase().startsWith(BYOK_URL_PREFIX)) return null;
  const id = trimmed.slice(BYOK_URL_PREFIX.length).split(/[/?#]/, 1)[0]?.trim();
  return id ? id : null;
}

const BYOK_GROUP_URL_PREFIX = 'byokgroup://';

export function buildByokGroupUrl(groupId: string): string {
  return `${BYOK_GROUP_URL_PREFIX}${groupId}/`;
}

export function isByokGroupUrl(url: string): boolean {
  return url.trim().toLowerCase().startsWith(BYOK_GROUP_URL_PREFIX);
}

export function byokGroupIdFromUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed.toLowerCase().startsWith(BYOK_GROUP_URL_PREFIX)) return null;
  const id = trimmed.slice(BYOK_GROUP_URL_PREFIX.length).split(/[/?#]/, 1)[0]?.trim();
  return id ? id : null;
}

export function isByokTargetUrl(url: string): boolean {
  return isByokUrl(url) || isByokGroupUrl(url);
}

export interface HiddenSources {
  providers: Provider[];
  byokIds: string[];
  byokGroupIds: string[];
}

export function isModelUrlHidden(url: string, hidden: HiddenSources): boolean {
  const byokId = byokIdFromUrl(url);
  if (byokId !== null) return hidden.byokIds.includes(byokId);
  const byokGroupId = byokGroupIdFromUrl(url);
  if (byokGroupId !== null) return hidden.byokGroupIds.includes(byokGroupId);
  return hidden.providers.includes(providerFromUrl(url));
}

export interface ByokInstanceSnapshot {
  id: string;
  name: string;
  providerType: ByokProviderType;
  baseUrl: string;
  model: string;
  hasKey: boolean;
  keyPreview: string;
  concurrency: number;
}

export interface ByokGroup {
  id: string;
  name: string;
  memberIds: string[];
}

export interface ByokGroupSnapshot {
  id: string;
  name: string;
  memberIds: string[];
}

export interface ByokGroupSaveRequest {
  id?: string;
  name: string;
  memberIds: string[];
}

export interface ByokSettingsSnapshot {
  instances: ByokInstanceSnapshot[];
  groups: ByokGroupSnapshot[];
}

export interface ByokInstanceSaveRequest {
  id?: string;
  name: string;
  providerType: ByokProviderType;
  baseUrl: string;
  model: string;
  apiKey: string;
  concurrency?: number;
}

export interface ByokConnectionProbe {
  id?: string;
  name?: string;
  baseUrl: string;
  apiKey: string;
  model?: string;
}

export interface ByokModelsResult {
  ok: boolean;
  models: string[];
  message?: string;
}

export interface ByokTestResult {
  ok: boolean;
  reply?: string;
  message?: string;
}

export interface ByokKeyTestResult extends ByokTestResult {
  id: string;
}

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
  size: number;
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

export interface ProviderAttachmentPolicy {
  maxFiles: number;
  maxFileBytes?: number;
  refusedExtensions?: readonly string[];
}

export const PROVIDER_ATTACHMENT_POLICIES: Record<Provider, ProviderAttachmentPolicy> = {
  gemini: { maxFiles: 10 },
  chatgpt: { maxFiles: 10 },
  claude: { maxFiles: 10 },
  perplexity: { maxFiles: 0 },
  deepseek: {
    maxFiles: 50,
    maxFileBytes: 100 * 1024 * 1024,
    refusedExtensions: [
      'heic', 'heif', 'rtf', 'odt', 'ods', 'odp',
      'text', 'jsonl', 'ndjson', 'env', 'zig', 'svelte', 'astro', 'gql', 'tfvars',
      'gitattributes', 'editorconfig', 'makefile',
    ],
  },
};

export const UPLOAD_CAPABLE_PROVIDER_LABELS = PROVIDERS
  .filter((provider) => PROVIDER_ATTACHMENT_POLICIES[provider].maxFiles > 0)
  .map((provider) => PROVIDER_LABELS[provider])
  .join(' / ');

export interface TrackpadGestureEvent {
  phase: 'begin' | 'end';
}

export type ReadingZoomCommand = 'in' | 'out' | 'reset';

export const IPC = {
  LOG: 'log',
  STATUS: 'status',
  QUEUE_UPDATE: 'queue:update',
  UPDATE_AVAILABLE: 'update:available',
  UPDATE_DOWNLOADED: 'update:downloaded',
  UPDATE_NOT_AVAILABLE: 'update:not-available',
  UPDATE_ERROR: 'update:error',
  FILE_LIST: 'file:list',
  OUTPUT_FILES_CHANGED: 'file:outputs-changed',
  UI_NOTIFICATION: 'ui:notification',
  TELEGRAM_RUNTIME: 'telegram:runtime',
  LINE_RUNTIME: 'line:runtime',
  SOCKET_BOT_RUNTIME: 'socket-bot:runtime',
  ACCOUNT_STATUS_CHANGED: 'account:status-changed',
  SECRET_HEALTH_CHANGED: 'secret:health-changed',
  GET_SECRET_HEALTH: 'secret:get-health',
  DELETE_BROKEN_SECRET: 'secret:delete-broken',

  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE: 'window:maximize',
  WINDOW_CLOSE: 'window:close',
  WINDOW_IS_MAXIMIZED: 'window:is-maximized',
  WINDOW_MAXIMIZED_CHANGED: 'window:maximized-changed',
  TRACKPAD_GESTURE: 'window:trackpad-gesture',
  SHOW_WORKER: 'show-worker',
  SITE_VERIFICATION_OPEN: 'site-verification:open',
  GET_ACCOUNT_STATUSES: 'account:get-statuses',
  OPEN_ACCOUNT_LOGIN: 'account:open-login',
  ACCOUNT_LOGOUT: 'account:logout',
  SITE_ACCOUNT_STATUS_CHANGED: 'site-account:status-changed',
  GET_SITE_ACCOUNT_STATUSES: 'site-account:get-statuses',
  OPEN_SITE_ACCOUNT_LOGIN: 'site-account:open-login',
  SITE_ACCOUNT_LOGOUT: 'site-account:logout',
  NETFLIX_BROWSERS_LIST: 'netflix-browser:list',
  NETFLIX_BROWSER_SET: 'netflix-browser:set',
  NETFLIX_BROWSER_PICK: 'netflix-browser:pick',
  NETFLIX_SWITCH_PROFILE: 'netflix-browser:switch-profile',
  PROVIDER_CLEAR_DATA: 'provider:clear-data',
  UPDATE_CHECK: 'update:check',
  UPDATE_INSTALL: 'update:install',
  GET_UPDATE_SOURCE: 'update:get-source',
  GET_FILE_LIST: 'file:get-list',
  SEARCH_FILE_LIST: 'file:search',
  GET_FILE_CONTENT: 'file:get-content',
  DELETE_FILE: 'file:delete',
  DELETE_FILES: 'file:delete-many',
  DELETE_FILES_PERMANENTLY: 'file:delete-permanently',
  DELETE_ALL_FILES: 'file:delete-all',
  TRASH_LIST: 'trash:list',
  TRASH_RESTORE: 'trash:restore',
  TRASH_PURGE: 'trash:purge',
  TRASH_CHANGED: 'trash:changed',
  UPDATE_FILE_H1: 'file:update-h1',
  CONVERSATION_SET_PINNED: 'conversation:set-pinned',
  CONVERSATION_MENU_STATE: 'conversation-menu:state',
  CONVERSATION_MENU_COMMAND: 'conversation-menu:command',
  EDIT_TURN_RESPONSE: 'file:edit-turn-response',
  REWIND_CONVERSATION: 'file:rewind-conversation',
  DROP_FAILED_TURN: 'file:drop-failed-turn',
  SET_TURN_TRANSLATION: 'file:set-turn-translation',
  CONVERSATION_HISTORY_LIST: 'conversation-history:list',
  CONVERSATION_HISTORY_GET: 'conversation-history:get',
  CONVERSATION_HISTORY_RESTORE: 'conversation-history:restore',
  CONVERSATION_HISTORY_DELETE: 'conversation-history:delete',
  CONVERSATION_HISTORY_DELETE_ALL: 'conversation-history:delete-all',
  CONVERSATION_HISTORY_SNAPSHOT: 'conversation-history:snapshot',
  NOTION_SEARCH: 'notion:search',
  NOTION_BROWSE: 'notion:browse',
  NOTION_IMPORT: 'notion:import',
  NOTION_STATUS: 'notion:status',
  NOTION_PULL: 'notion:pull',
  NOTION_PUSH: 'notion:push',
  NOTION_RESOLVE: 'notion:resolve',
  NOTION_REVERT: 'notion:revert',
  NOTION_CONNECTED: 'notion:connected',
  YTDL_TOOLS_GET: 'ytdl-tools:get',
  YTDL_TOOLS_STATE: 'ytdl-tools:state',
  YTDL_TOOLS_INSTALL: 'ytdl-tools:install',
  YTDL_TOOLS_CHECK_UPDATE: 'ytdl-tools:check-update',
  YTDL_TOOLS_REMOVE: 'ytdl-tools:remove',
  YTDL_TOOLS_SET_CUSTOM: 'ytdl-tools:set-custom',
  YTDL_TOOLS_SET_NIGHTLY: 'ytdl-tools:set-nightly',
  MANAGED_TOOLS_GET: 'managed-tools:get',
  MANAGED_TOOLS_STATE: 'managed-tools:state',
  MANAGED_TOOLS_INSTALL: 'managed-tools:install',
  MANAGED_TOOLS_CHECK_UPDATE: 'managed-tools:check-update',
  MANAGED_TOOLS_REMOVE: 'managed-tools:remove',
  MANAGED_TOOLS_SET_CUSTOM: 'managed-tools:set-custom',
  DOWNLOADS_KEEP_GET: 'downloads-keep:get',
  DOWNLOADS_KEEP_SET: 'downloads-keep:set',
  BOT_DOWNLOAD_CAP_GET: 'bot-download-cap:get',
  BOT_DOWNLOAD_CAP_SET: 'bot-download-cap:set',
  BOT_USER_DOWNLOAD_CAPS_GET: 'bot-user-download-caps:get',
  BOT_USER_DOWNLOAD_CAP_SET: 'bot-user-download-cap:set',
  START_CONVERSATION: 'file:start-conversation',
  IMPORT_CONVERSATIONS: 'file:import-conversations',
  START_FILE_DRAG: 'file:start-drag',
  CONVERSATION_MOVE: 'file:conversation-move',
  CONVERSATION_MOVED: 'file:conversation-moved',
  FOLDER_LIST: 'folder:list',
  FOLDER_CREATE: 'folder:create',
  FOLDER_RENAME: 'folder:rename',
  FOLDER_DELETE: 'folder:delete',
  FOLDER_LIST_CHANGED: 'folder:list-changed',
  GET_SIDEBAR_VIEW: 'ui:get-sidebar-view',
  UPDATE_SIDEBAR_VIEW: 'ui:update-sidebar-view',
  UPDATE_HOTKEY: 'hotkey:update',
  GET_HOTKEY: 'hotkey:get',
  GET_REGION_HOTKEY: 'region-hotkey:get',
  UPDATE_REGION_HOTKEY: 'region-hotkey:update',
  REGION_CAPTURE_READY: 'region-capture:ready',
  REGION_CAPTURE_TAKE: 'region-capture:take',
  SET_HOTKEY_PAUSED: 'hotkey:set-paused',
  GET_SHORTCUTS: 'shortcuts:get',
  UPDATE_SHORTCUTS: 'shortcuts:update',
  GET_AI_URL: 'ai:get-url',
  UPDATE_AI_URL: 'ai:update-url',
  AI_URL_CHANGED: 'ai:url-changed',
  SETTINGS_CHANGED: 'settings:changed',
  GET_HIDDEN_SOURCES: 'sources:get-hidden',
  UPDATE_HIDDEN_SOURCES: 'sources:update-hidden',
  GET_LANGUAGE_LIST: 'language:get-list',
  GET_LANGUAGE_CONTENT: 'language:get-content',
  OPEN_LANGUAGES_FOLDER: 'language:open-folder',
  GET_CURRENT_LOCALE: 'language:get-current',
  SET_CURRENT_LOCALE: 'language:set-current',
  SET_LOCALE_AUTO: 'language:set-auto',
  OPEN_THIRD_PARTY_LICENSES: 'license:open-third-party',
  OPEN_EXTERNAL_URL: 'url:open-external',
  TRIGGER_PROMPT_WITH_OPTIONS: 'prompt:trigger-with-options',
  CHAT_STOP_SEND: 'prompt:stop-send',
  CHAT_TURN: 'chat:turn',
  CHAT_SHELL_INFO: 'chat:shell-info',
  CHAT_SHELL_RUN: 'chat:shell-run',
  CHAT_SHELL_STOP: 'chat:shell-stop',
  CHAT_SHELL_OUTPUT: 'chat:shell-output',
  GET_SYNC_SYSTEM_LANGUAGE_TO_MODEL: 'prompt:get-sync-system-language-to-model',
  UPDATE_SYNC_SYSTEM_LANGUAGE_TO_MODEL: 'prompt:update-sync-system-language-to-model',
  GET_ONE_SHOT_TEMPORARY_CHAT: 'accounts:get-one-shot-temporary-chat',
  UPDATE_ONE_SHOT_TEMPORARY_CHAT: 'accounts:update-one-shot-temporary-chat',
  GET_PROVIDER_FALLBACK: 'accounts:get-provider-fallback',
  UPDATE_PROVIDER_FALLBACK: 'accounts:update-provider-fallback',
  GET_NOTIFY_ON_COMPLETE: 'notify:get-on-complete',
  UPDATE_NOTIFY_ON_COMPLETE: 'notify:update-on-complete',
  RESET_SETTINGS: 'settings:reset',
  SHOW_IN_FOLDER: 'file:show-in-folder',
  EXPORT_CONVERSATION_MARKDOWN: 'file:export-markdown',
  OPEN_PATH: 'file:open-path',
  OPEN_FILE_WITH: 'file:open-with',
  TURN_FILE_ACTION: 'file:turn-file-action',
  COPY_FILES_TO_CLIPBOARD: 'file:copy-to-clipboard',
  COMPOSER_EDITOR_OPEN: 'composer:editor-open',
  COMPOSER_EDITOR_FINISH: 'composer:editor-finish',
  COMPOSER_EDITOR_EVENT: 'composer:editor-event',
  COMPOSER_EDITOR_SETTINGS_GET: 'composer:editor-settings-get',
  COMPOSER_EDITOR_SETTINGS_SET: 'composer:editor-settings-set',
  CAPTURE_MARKDOWN_IMAGE: 'markdown:capture-image',
  EXPORT_FILES_ZIP: 'file:export-zip',
  BATCH_CAPTURE_START: 'markdown:batch-capture-start',
  BATCH_CAPTURE_STOP: 'markdown:batch-capture-stop',
  BATCH_CAPTURE_PROGRESS: 'markdown:batch-capture-progress',
  SHARE_CREATE_LINK: 'share:create-link',
  SHARE_REVOKE_LINK: 'share:revoke-link',
  GET_SHARE_SETTINGS: 'share:get-settings',
  UPDATE_SHARE_SETTINGS: 'share:update-settings',
  CANCEL_QUEUE_TASK: 'queue:cancel-task',
  FORCE_SKIP_ACTIVE_TASK: 'queue:force-skip-active',
  COPY_TEXT_TO_CLIPBOARD: 'clipboard:write-text',
  ATTACHMENT_STASH_BYTES: 'attachment:stash-bytes',
  ATTACHMENT_FROM_CLIPBOARD: 'attachment:from-clipboard',
  CLIPBOARD_PASTE_PATHS: 'clipboard:paste-paths',
  GET_TELEGRAM_SETTINGS: 'telegram:get-settings',
  UPDATE_TELEGRAM_ENABLED: 'telegram:update-enabled',
  UPDATE_TELEGRAM_BOT_TOKEN: 'telegram:update-bot-token',
  UPDATE_TELEGRAM_LARGE_UPLOAD: 'telegram:update-large-upload',
  CLEAR_TELEGRAM_LARGE_UPLOAD: 'telegram:clear-large-upload',
  TEST_TELEGRAM_LARGE_UPLOAD: 'telegram:test-large-upload',
  UPDATE_TELEGRAM_ALLOW_GROUP_COMMANDS: 'telegram:update-allow-group-commands',
  UPDATE_TELEGRAM_REPLACE_LINK_MESSAGE: 'telegram:update-replace-link-message',
  BOT_SET_PERMISSIONS: 'bot:set-permissions',
  BOT_SET_DEFAULT_GRANTS: 'bot:set-default-grants',
  BOT_SET_GROUP_PERMISSIONS: 'bot:set-group-permissions',
  BOT_SET_BLOCKED: 'bot:set-blocked',
  BOT_APPROVE_PAIRING_REQUEST: 'bot:approve-pairing-request',
  BOT_GET_AUDIENCE: 'bot:get-audience',
  UPDATE_TELEGRAM_LLM_DIRECT: 'telegram:update-llm-direct',
  GET_BOT_PROVIDER_COMMANDS: 'bot:get-provider-commands',
  UPDATE_BOT_PROVIDER_COMMANDS: 'bot:update-provider-commands',
  GET_BOT_BUILTIN_COMMANDS: 'bot:get-builtin-commands',
  UPDATE_BOT_BUILTIN_COMMANDS: 'bot:update-builtin-commands',
  GET_BOT_BYOK_COMMANDS: 'bot:get-byok-commands',
  UPDATE_BOT_BYOK_COMMANDS: 'bot:update-byok-commands',
  GENERATE_TELEGRAM_PAIRING_CODE: 'telegram:generate-pairing-code',
  REVOKE_TELEGRAM_PAIRING_CODE: 'telegram:revoke-pairing-code',
  UNPAIR_TELEGRAM_USER: 'telegram:unpair-user',
  FORGET_TELEGRAM_CHANNEL: 'telegram:forget-channel',
  GET_LINE_SETTINGS: 'line:get-settings',
  UPDATE_LINE_ENABLED: 'line:update-enabled',
  UPDATE_LINE_CREDENTIALS: 'line:update-credentials',
  UPDATE_LINE_PORT: 'line:update-port',
  UPDATE_LINE_LLM_DIRECT: 'line:update-llm-direct',
  GENERATE_LINE_PAIRING_CODE: 'line:generate-pairing-code',
  REVOKE_LINE_PAIRING_CODE: 'line:revoke-pairing-code',
  UNPAIR_LINE_USER: 'line:unpair-user',
  LIST_LINE_CHATS: 'line:list-chats',
  LIST_LINE_SELF_TARGETS: 'line:list-self-targets',
  REFRESH_LINE_ACCOUNT: 'line:refresh-account',
  LINE_ACCOUNTS_LIST: 'line:accounts-list',
  LINE_ACCOUNTS_LABEL: 'line:accounts-label',
  LINE_ACCOUNTS_LOGOUT: 'line:accounts-logout',
  LINE_ACCOUNTS_SCOPE: 'line:accounts-scope',
  LINE_ACCOUNTS_SYNC: 'line:accounts-sync',
  LINE_ACCOUNTS_BOT: 'line:accounts-bot',
  LINE_ACCOUNTS_RELOGIN: 'line:accounts-relogin',
  LINE_ACCOUNTS_PC: 'line:accounts-pc',
  LINE_PC_IN_USE: 'line:pc-in-use',
  LINE_PC_IN_USE_CHANGED: 'line:pc-in-use-changed',
  LINE_LOGIN_START: 'line:login-start',
  LINE_LOGIN_POLL: 'line:login-poll',
  LINE_LOGIN_CANCEL: 'line:login-cancel',
  SOCKET_BOT_GET_SETTINGS: 'socket-bot:get-settings',
  SOCKET_BOT_UPDATE_ENABLED: 'socket-bot:update-enabled',
  SOCKET_BOT_UPDATE_SECRETS: 'socket-bot:update-secrets',
  SOCKET_BOT_UPDATE_LLM_DIRECT: 'socket-bot:update-llm-direct',
  SOCKET_BOT_GENERATE_PAIRING_CODE: 'socket-bot:generate-pairing-code',
  SOCKET_BOT_REVOKE_PAIRING_CODE: 'socket-bot:revoke-pairing-code',
  SOCKET_BOT_UNPAIR_USER: 'socket-bot:unpair-user',
  BOT_RECONNECT: 'bot:reconnect',
  GET_EMAIL_SETTINGS: 'email:get-settings',
  UPDATE_EMAIL_CREDENTIALS: 'email:update-credentials',
  REMOVE_MAIL_ACCOUNT: 'email:remove-account',
  MAIL_MICROSOFT_SIGN_IN: 'email:microsoft-sign-in',
  MAIL_MICROSOFT_CANCEL: 'email:microsoft-cancel',
  SET_DEFAULT_MAIL_ACCOUNT: 'email:set-default-account',
  GET_DATA_KEY_STATUS: 'datakey:get-status',
  UPDATE_DATA_KEY: 'datakey:update',
  CALENDAR_LIST: 'calendar:list',
  CALENDAR_SAVE: 'calendar:save',
  CALENDAR_REMOVE: 'calendar:remove',
  CALENDAR_TEST: 'calendar:test',
  CALDAV_LIST: 'caldav:list',
  CALDAV_SAVE: 'caldav:save',
  CALDAV_REMOVE: 'caldav:remove',
  CALDAV_REFRESH: 'caldav:refresh',
  GET_PROMPT_PREFERENCES: 'prompt:get-preferences',
  UPDATE_PROMPT_PREFERENCES: 'prompt:update-preferences',
  GET_LINK_ANALYSIS_PREFERENCES: 'link-analysis:get-preferences',
  UPDATE_LINK_ANALYSIS_PREFERENCES: 'link-analysis:update-preferences',
  PROMPT_AUTHOR_GENERATE: 'prompt-author:generate',
  PROMPT_AUTHOR_CANCEL: 'prompt-author:cancel',
  GET_YOUTUBE_PROMPT: 'youtube:get-prompt',
  UPDATE_YOUTUBE_PROMPT: 'youtube:update-prompt',
  GET_STORY_STYLE: 'story-style:get',
  UPDATE_STORY_STYLE: 'story-style:update',
  GET_RESPONSE_TIMEOUT: 'response:get-timeout',
  UPDATE_RESPONSE_TIMEOUT: 'response:update-timeout',
  GET_APP_VERSION: 'app:get-version',
  GET_APP_ICON_DATA_URL: 'app:get-icon-data-url',
  GET_CLOSE_TO_TRAY: 'tray:get-close-to-tray',
  UPDATE_CLOSE_TO_TRAY: 'tray:update-close-to-tray',
  GET_LAUNCH_AT_STARTUP: 'startup:get-launch',
  UPDATE_LAUNCH_AT_STARTUP: 'startup:update-launch',
  LAUNCH_AT_STARTUP_CHANGED: 'startup:launch-changed',
  NOTIFY_ON_COMPLETE_CHANGED: 'notify:on-complete-changed',
  MEMORY_GET: 'memory:get',
  MEMORY_SET_ENABLED: 'memory:set-enabled',
  MEMORY_ADD: 'memory:add',
  MEMORY_UPDATE: 'memory:update',
  MEMORY_DELETE: 'memory:delete',
  MEMORY_CLEAR: 'memory:clear',
  MEMORY_UNDO: 'memory:undo',
  MEMORY_SET_BOT_SELF: 'memory:set-bot-self',
  MEMORY_CHANGED: 'memory:changed',
  MEMORY_CURATE_GET_MODEL: 'memory:curate-get-model',
  MEMORY_CURATE_PROPOSE: 'memory:curate-propose',
  MEMORY_CURATE_CANCEL: 'memory:curate-cancel',
  MEMORY_CURATE_APPLY: 'memory:curate-apply',
  MEMORY_CURATE_UNDO: 'memory:curate-undo',
  MEMORY_EXPORT_FILE: 'memory:export-file',
  MEMORY_IMPORT_FILE: 'memory:import-file',
  AGENT_TRUSTED_COMMANDS_LIST: 'agent-trusted-commands:list',
  AGENT_TRUSTED_COMMANDS_REMOVE: 'agent-trusted-commands:remove',
  AGENT_TRUSTED_COMMANDS_CLEAR: 'agent-trusted-commands:clear',
  AGENT_TRUSTED_COMMANDS_CHANGED: 'agent-trusted-commands:changed',
  SKILLS_LIST: 'skills:list',
  SKILLS_RESTORE_BUNDLED: 'skills:restore-bundled',
  SKILLS_SET_ENABLED: 'skills:set-enabled',
  SKILLS_PICK_IMPORT: 'skills:pick-import',
  SKILLS_INSPECT: 'skills:inspect',
  SKILLS_INSTALL: 'skills:install',
  SKILLS_DISCARD: 'skills:discard',
  SKILLS_READ: 'skills:read',
  SKILLS_SAVE: 'skills:save',
  SKILLS_CREATE: 'skills:create',
  SKILLS_DELETE: 'skills:delete',
  SKILLS_EXPORT: 'skills:export',
  SKILLS_OPEN_FOLDER: 'skills:open-folder',
  SKILLS_CHANGED: 'skills:changed',
  SKILLS_DRAFT: 'skills:draft',
  SKILLS_TRY: 'skills:try',
  LEGAL_CONSULT: 'legal:consult',
  LEGAL_CONSULT_CANCEL: 'legal:consult-cancel',
  SKILLS_DRAFT_CANCEL: 'skills:draft-cancel',
  SKILLS_DRAFT_PROGRESS: 'skills:draft-progress',
  SKILLS_DEFAULT_MODEL: 'skills:default-model',
  SKILLS_TEST: 'skills:test',
  SKILLS_CHECK_UPDATES: 'skills:check-updates',
  WRITING_TOOLS_GET_MODEL: 'writing:get-model',
  WRITING_TOOLS_RUN: 'writing:run',
  WRITING_TOOLS_CANCEL: 'writing:cancel',
  WRITING_TOOLS_PROGRESS: 'writing:progress',
  AI_NAME_SUGGEST: 'ai-name:suggest',
  AI_NAME_CANCEL: 'ai-name:cancel',
  FLOW_ASSIST_EDIT: 'flow-assist:edit',
  FLOW_ASSIST_EXPLAIN: 'flow-assist:explain',
  FLOW_ASSIST_NAMES: 'flow-assist:names',
  FLOW_ASSIST_KEYS: 'flow-assist:keys',
  FLOW_ASSIST_CANCEL: 'flow-assist:cancel',
  DOC_ASSISTANT_RUN: 'doc-assistant:run',
  DOC_ASSISTANT_CANCEL: 'doc-assistant:cancel',
  DOC_ASSISTANT_PROGRESS: 'doc-assistant:progress',
  TRANSLATE_RUN: 'translate:run',
  TRANSLATE_CANCEL: 'translate:cancel',
  TRANSLATE_PROGRESS: 'translate:progress',
  TRANSLATE_CONVERSATION: 'translate:conversation',
  TRANSLATE_CONVERSATION_CANCEL: 'translate:conversation-cancel',
  TRANSLATE_CONVERSATION_PROGRESS: 'translate:conversation-progress',
  PERPLEXITY_MODEL_GET: 'perplexity-model:get',
  PERPLEXITY_MODEL_SET: 'perplexity-model:set',
  PERPLEXITY_MODEL_REFRESH: 'perplexity-model:refresh',
  PERPLEXITY_MODEL_CHANGED: 'perplexity-model:changed',
  GEMINI_MODEL_GET: 'gemini-model:get',
  GEMINI_MODEL_SET: 'gemini-model:set',
  GEMINI_MODEL_REFRESH: 'gemini-model:refresh',
  GEMINI_MODEL_CHANGED: 'gemini-model:changed',
  CLAUDE_MODEL_GET: 'claude-model:get',
  CLAUDE_MODEL_SET: 'claude-model:set',
  CLAUDE_MODEL_REFRESH: 'claude-model:refresh',
  CLAUDE_MODEL_CHANGED: 'claude-model:changed',
  CHATGPT_MODEL_GET: 'chatgpt-model:get',
  CHATGPT_MODEL_SET: 'chatgpt-model:set',
  CHATGPT_MODEL_REFRESH: 'chatgpt-model:refresh',
  CHATGPT_MODEL_CHANGED: 'chatgpt-model:changed',
  BYOK_GET_SETTINGS: 'byok:get-settings',
  BYOK_SAVE_INSTANCE: 'byok:save-instance',
  BYOK_DELETE_INSTANCE: 'byok:delete-instance',
  BYOK_LIST_MODELS: 'byok:list-models',
  BYOK_TEST_INSTANCE: 'byok:test-instance',
  BYOK_TEST_KEYS: 'byok:test-keys',
  BYOK_SAVE_GROUP: 'byok:save-group',
  BYOK_DELETE_GROUP: 'byok:delete-group',
  MCP_LIST_SERVERS: 'mcp:list-servers',
  MCP_SAVE_SERVER: 'mcp:save-server',
  MCP_DELETE_SERVER: 'mcp:delete-server',
  MCP_CONNECT_SERVER: 'mcp:connect-server',
  MCP_DISCONNECT_SERVER: 'mcp:disconnect-server',
  MCP_SET_BUILTIN_ENABLED: 'mcp:set-builtin-enabled',
  MCP_ASK_BEFORE_WRITES: 'mcp:ask-before-writes',
  MCP_SERVER_STATUS: 'mcp:server-status',
  MCP_FLOW_TOOLS: 'mcp:flow-tools',
  NAVIGATE_SETTINGS: 'navigate:settings',
  SHOW_CLOSE_DIALOG: 'close-dialog:show',
  RESPOND_CLOSE_DIALOG: 'close-dialog:respond',
  AGENT_CONFIRM_SHOW: 'agent-confirm:show',
  AGENT_CONFIRM_RESPOND: 'agent-confirm:respond',
  AGENT_CONFIRM_DISMISS: 'agent-confirm:dismiss',
  CLOSE_TO_TRAY_CHANGED: 'tray:close-to-tray-changed',
  GET_THEME: 'theme:get',
  UPDATE_THEME: 'theme:update',
  GET_LAYOUT_MODE: 'ui:get-layout-mode',
  UPDATE_LAYOUT_MODE: 'ui:update-layout-mode',
  GET_SHOW_TOKEN_USAGE: 'ui:get-show-token-usage',
  UPDATE_SHOW_TOKEN_USAGE: 'ui:update-show-token-usage',
  GET_BACKDROP_MOTION: 'ui:get-backdrop-motion',
  UPDATE_BACKDROP_MOTION: 'ui:update-backdrop-motion',
  GET_SHOW_RECAP: 'ui:get-show-recap',
  UPDATE_SHOW_RECAP: 'ui:update-show-recap',
  GET_LINK_RECOGNITION: 'links:get-recognition',
  SET_LINK_RECOGNITION: 'links:set-recognition',
  LINK_RECOGNITION_CHANGED: 'links:recognition-changed',
  GET_MARKDOWN_ZOOM: 'ui:get-markdown-zoom',
  UPDATE_MARKDOWN_ZOOM: 'ui:update-markdown-zoom',
  GET_SYSTEM_TEXT_SCALE: 'ui:get-system-text-scale',
  SYSTEM_TEXT_SCALE_CHANGED: 'ui:system-text-scale-changed',
  READING_ZOOM_COMMAND: 'ui:reading-zoom-command',
  GET_READING_PREFS: 'ui:get-reading-prefs',
  UPDATE_READING_PREFS: 'ui:update-reading-prefs',
  GET_CAPTURE_SETTINGS: 'capture:get-settings',
  UPDATE_CAPTURE_SETTINGS: 'capture:update-settings',
  GET_QUICK_EXPORT: 'capture:get-quick-export',
  UPDATE_QUICK_EXPORT: 'capture:update-quick-export',
  OPEN_CONFIG_DIR: 'config:open-dir',
  OPEN_LOG_DIR: 'log:open-dir',
  LOG_HISTORY: 'log:history',
  BACKUP_CATEGORIES: 'backup:categories',
  BACKUP_EXPORT: 'backup:export',
  BACKUP_INSPECT: 'backup:inspect',
  BACKUP_IMPORT: 'backup:import',
  SELECT_PATH: 'dialog:select-path',
  FLOW_GET_ALL: 'flow:get-all',
  FLOW_SAVE: 'flow:save',
  FLOW_VERSIONS_LIST: 'flow-versions:list',
  FLOW_VERSION_RESTORE: 'flow-versions:restore',
  FLOW_VERSION_DELETE: 'flow-versions:delete',
  FLOW_VERSIONS_CLEAR: 'flow-versions:clear',
  FLOW_DELETE: 'flow:delete',
  FLOW_DELETE_MANY: 'flow:delete-many',
  FLOW_SET_ENABLED_MANY: 'flow:set-enabled-many',
  FLOW_DUPLICATE: 'flow:duplicate',
  FLOW_REORDER: 'flow:reorder',
  FLOW_FOLDER_LIST: 'flow-folder:list',
  FLOW_FOLDER_CREATE: 'flow-folder:create',
  FLOW_FOLDER_RENAME: 'flow-folder:rename',
  FLOW_FOLDER_DELETE: 'flow-folder:delete',
  FLOW_FOLDER_MOVE: 'flow-folder:move',
  FLOW_FOLDERS_CHANGED: 'flow-folder:changed',
  FLOW_FOLDER_RUN: 'flow-folder:run',
  FLOW_FOLDER_RUN_STOP: 'flow-folder:run-stop',
  FLOW_FOLDER_RUN_LIST: 'flow-folder:run-list',
  FLOW_FOLDER_RUN_CHANGED: 'flow-folder:run-changed',
  FLOW_FOLDER_SORT_GET_MODEL: 'flow-folder:sort-get-model',
  FLOW_FOLDER_SORT_PROPOSE: 'flow-folder:sort-propose',
  FLOW_FOLDER_SORT_CANCEL: 'flow-folder:sort-cancel',
  FLOW_FOLDER_SORT_APPLY: 'flow-folder:sort-apply',
  FLOW_FOLDER_SORT_UNDO: 'flow-folder:sort-undo',
  FLOW_EXECUTE: 'flow:execute',
  FLOW_RUN_CHAT_COMMAND: 'flow:run-chat-command',
  FLOW_CHAT_COMMAND_PROGRESS: 'flow:chat-command-progress',
  FLOW_ABORT: 'flow:abort',
  FLOW_STOP_CHAT_COMMAND: 'flow:stop-chat-command',
  FLOW_GENERATE: 'flow:generate',
  FLOW_BUILD_PROGRESS: 'flow:build-progress',
  FLOW_GET_AI_URL: 'flow:get-ai-url',
  FLOW_CREATED: 'flow:created',
  FLOW_UPDATED: 'flow:updated',
  FLOW_REMOVED: 'flow:removed',
  FLOW_EXECUTION_LOG: 'flow:execution-log',
  FLOW_EXECUTION_STARTED: 'flow:execution-started',
  FLOW_EXECUTION_ENDED: 'flow:execution-ended',
  FLOW_PREVIEW_SCHEDULE: 'flow:preview-schedule',
  FLOW_WATCH_MISSING: 'flow:watch-missing',
  FLOW_WATCH_MISSING_GET: 'flow:watch-missing-get',
  FLOW_SETUP_BLOCKERS: 'flow:setup-blockers',
  FLOW_EXPORT: 'flow:export',
  FLOW_EXPORT_RESULT: 'flow:export-result',
  AGENT_RUN: 'agent:run',
  AGENT_TRACE: 'agent:trace',
  AGENT_CANCEL: 'agent:cancel',
  AGENT_NOTE: 'agent:note',
  AGENT_RESUME: 'agent:resume',
  AGENT_LIST_RESUMABLE: 'agent:list-resumable',
  AGENT_GET_RUN: 'agent:get-run',
  AGENT_DISCARD: 'agent:discard',
  AGENT_SET_CONNECTORS: 'agent:set-connectors',
  RSS_HAS_CHECKPOINT: 'rss:has-checkpoint',
  RSS_CLEAR_CHECKPOINT: 'rss:clear-checkpoint',
  RSS_DISCOVER_FEED: 'rss:discover-feed',
  RSS_PREVIEW_FEED: 'rss:preview-feed',
  RSS_CANCEL_PREVIEW: 'rss:cancel-preview',
  RSS_ANALYZE_KINDS: 'rss:analyze-kinds',
  RSS_TRY_SKIP: 'rss:try-skip',
  RSS_CANCEL_SKIP_SETUP: 'rss:cancel-skip-setup',
  RSS_SKIPPED_LIST: 'rss:skipped-list',
  SCRAPER_HAS_CHECKPOINT: 'scraper:has-checkpoint',
  SCRAPER_CLEAR_CHECKPOINT: 'scraper:clear-checkpoint',
  SCRAPER_PICK_SELECTOR: 'scraper:pick-selector',
  YT_SUBS_HAS_CHECKPOINT: 'youtube-subs:has-checkpoint',
  YT_SUBS_CLEAR_CHECKPOINT: 'youtube-subs:clear-checkpoint',
  X_POSTS_HAS_CHECKPOINT: 'x-posts:has-checkpoint',
  X_POSTS_CLEAR_CHECKPOINT: 'x-posts:clear-checkpoint',
  PTT_BOARD_HAS_CHECKPOINT: 'ptt-board:has-checkpoint',
  PTT_BOARD_CLEAR_CHECKPOINT: 'ptt-board:clear-checkpoint',
  LINE_READ_HAS_CHECKPOINT: 'line-read:has-checkpoint',
  LINE_READ_CLEAR_CHECKPOINT: 'line-read:clear-checkpoint',
  PTT_FIND_BOARDS: 'ptt-board:find-boards',
  PTT_PREVIEW_BOARD: 'ptt-board:preview',
  PTT_CANCEL_PREVIEW: 'ptt-board:cancel-preview',
  KB_LIST: 'knowledge:list',
  KB_PICK_FOLDER: 'knowledge:pick-folder',
  KB_SAVE: 'knowledge:save',
  KB_REMOVE: 'knowledge:remove',
  KB_SYNC: 'knowledge:sync',
  KB_OPEN_CITATION: 'knowledge:open-citation',
  KB_OPEN_FOLDER: 'knowledge:open-folder',
  KB_FILES: 'knowledge:files',
  KB_FILE_DETAIL: 'knowledge:file-detail',
  KB_FILE_PREVIEW: 'knowledge:file-preview',
  KB_SEARCH: 'knowledge:search',
  KB_IMPORT: 'knowledge:import',
  KB_PICK_FILES: 'knowledge:pick-files',
  KB_DELETE_FILES: 'knowledge:delete-files',
  KB_OPEN_FILE: 'knowledge:open-file',
  KB_REVEAL_FILE: 'knowledge:reveal-file',
  KB_ANALYZE: 'knowledge:analyze',
  KB_ANALYZE_CANCEL: 'knowledge:analyze-cancel',
  KB_AI_CLEAR: 'knowledge:ai-clear',
  KB_ANALYSIS: 'knowledge:analysis',
  KB_STATUS: 'knowledge:status',
  KB_CHANGED: 'knowledge:changed',
  CAPTURE_PAGE: 'browser:capture-page',
  METRICS_GET: 'metrics:get',
  METRICS_CONVERSATION_TOKENS: 'metrics:conversation-tokens',
  METRICS_RESET: 'metrics:reset',
  METRICS_CHANGED: 'metrics:changed',
  FLOW_METRICS_GET: 'flow-metrics:get',
  FLOW_METRICS_CHANGED: 'flow-metrics:changed',
  GET_METRICS_ENABLED: 'metrics:get-enabled',
  UPDATE_METRICS_ENABLED: 'metrics:update-enabled',
  GET_NOTIFY_EVENTS: 'notify:get-events',
  UPDATE_NOTIFY_EVENTS: 'notify:update-events',
  TEMP_CHAT_GET_MODE: 'temp-chat:get-mode',
  TEMP_CHAT_SET_MODE: 'temp-chat:set-mode',
  TEMP_CHAT_MODE_CHANGED: 'temp-chat:mode-changed',
  TEMP_CHAT_RESULT: 'temp-chat:result',
} as const;

export interface TempChatResult {
  content: string;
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

export interface FlowExecutionEvent {
  flowId: string;
  name: string;
  outcome?: 'succeeded' | 'failed' | 'stopped';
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

export type BackupCategoryId = 'config' | 'flows' | 'checkpoints' | 'memory' | 'userMemory' | 'skills' | 'outputs' | 'history';

export const BACKUP_CATEGORY_IDS: readonly BackupCategoryId[] = [
  'config',
  'flows',
  'checkpoints',
  'memory',
  'userMemory',
  'skills',
  'outputs',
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
  snapshot?: SettingsSnapshot;
  error?: string;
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
  notion?: true;
  pinned?: true;
  folder?: string;
  createdAt?: string;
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
    id: 'open-worker-window' | 'open-secret-settings' | 'open-site-verification' | 'open-bot-settings';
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

export type BotRuntimeStatus = 'idle' | 'starting' | 'running' | 'reconnecting' | 'error';

export type TelegramRuntimeStatus = BotRuntimeStatus | 'stopping';

export interface PendingPairingCode {
  code: string;
  createdAt: string;
  expiresAt: string;
}

export type TelegramPendingCode = PendingPairingCode;

export interface TelegramPairedUser {
  userId: number;
  username?: string;
  firstName?: string;
  lastName?: string;
  pairedAt: string;
}

export interface TelegramPairingState {
  pendingCodes: TelegramPendingCode[];
  pairedUsers: TelegramPairedUser[];
}

export type TelegramChatKind = 'group' | 'supergroup' | 'channel';

export interface TelegramChannel {
  chatId: number;
  title: string;
  username?: string;
  chatType?: TelegramChatKind;
  canPost: boolean;
}

export type BotContactKind = 'user' | 'chat';

export type BotReachability = 'ok' | 'blocked' | 'deactivated' | 'removed' | 'not_found' | 'no_rights';

export interface BotContact {
  platform: BotPlatform;
  kind: BotContactKind;
  id: string;
  title?: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  chatType?: TelegramChatKind;
  pairedAt?: string;
  firstSeenAt: string;
  lastSeenAt: string;
  reachability: BotReachability;
  unreachableSince?: string;
  lastError?: string;
  lastUsedAt?: string;
  useCount?: number;
  lastUsedChatId?: string;
  pairingRequestedAt?: string;
  pairingCardAt?: string;
}

export interface BotAudienceGroup {
  id: string;
  title?: string;
  reachability: BotReachability;
  grants: BotGroupGrant[];
  pending: boolean;
}

export interface BotAudienceUser {
  id: string;
  name: string;
  username?: string;
  lastUsedAt: string;
  useCount: number;
  where: string;
  blocked: boolean;
  requested?: true;
}

export interface BotAudienceSnapshot {
  groups: BotAudienceGroup[];
  users: BotAudienceUser[];
}

export interface BotProviderCommand {
  enabled: boolean;
  command: string;
}

export interface BotLlmDirectConfig {
  targetUrl: string;
}

export interface BotBuiltinCommand {
  enabled: boolean;
  command: string;
  targetUrl: string;
}

export interface BotBuiltinCommands extends Record<BotBuiltinCommandKey, BotBuiltinCommand> {
  askTtlMinutes: number;
}

export type BotByokCommands = Record<string, boolean>;

export interface BotByokCommandInfo {
  id: string;
  kind: 'key' | 'group';
  name: string;
  command: string;
  enabled: boolean;
  hidden: boolean;
}

export interface TelegramReplyTarget {
  chatId: number;
  userId: number;
  requestMessageId?: number;
  queuedMessageId?: number;
  command: string;
}

export interface TelegramRuntimeSnapshot {
  status: TelegramRuntimeStatus;
  botUsername?: string;
  readsAllGroupMessages?: boolean;
  errorMessage?: string;
  updatedAt: string;
}

export interface TelegramSettingsSnapshot {
  enabled: boolean;
  hasToken: boolean;
  tokenPreview: string;
  largeUpload: TelegramLargeUploadSnapshot;
  allowGroupCommands: boolean;
  replaceLinkMessage: boolean;
  permissions: Record<string, BotGrant[]>;
  defaultGrants: BotGrant[];
  llmDirect: BotLlmDirectConfig;
  runtime: TelegramRuntimeSnapshot;
  pairing: TelegramPairingState;
  channels: TelegramChannel[];
  contacts: BotContact[];
}

export type LineRuntimeStatus = BotRuntimeStatus;

export interface LineAccountInfo {
  basicId: string;
  displayName: string;
  chatModeOn: boolean;
  webhookActive?: boolean;
  addFriendUrl: string;
}

export interface LineRuntimeSnapshot {
  status: LineRuntimeStatus;
  webhookPath?: string;
  errorMessage?: string;
  account?: LineAccountInfo;
  updatedAt: string;
}

export type LinePendingCode = PendingPairingCode;

export interface LinePairedUser {
  userId: string;
  displayName?: string;
  pairedAt: string;
}

export interface LinePairingState {
  pendingCodes: LinePendingCode[];
  pairedUsers: LinePairedUser[];
}

export interface LinePendingCodeView extends LinePendingCode {
  deepLink: string;
}

export interface LinePairingSnapshot {
  pendingCodes: LinePendingCodeView[];
  pairedUsers: LinePairedUser[];
}

export interface LineReplyTarget {
  userId: string;
  chatId: string;
}

export interface LineChatOption {
  id: string;
  name: string;
  type: string;
}

export type LineChatListResult =
  | { ok: true; chats: LineChatOption[] }
  | { ok: false; reason: 'disabled' | 'error'; message: string };

export interface LineSelfTargetOption {
  id: string;
  name: string;
  type: 'group' | 'personal';
  lastMessageAt?: string;
  sendable: 'ready' | 'needsOpen';
}

export type LineSelfTargetListResult =
  | { ok: true; ownId: string; ownName: string; targets: LineSelfTargetOption[] }
  | { ok: false; reason: 'disabled' | 'error'; message: string };

export interface LineAccountView {
  id: string;
  kind: 'pc' | 'native';
  handle: string;
  label: string;
  name: string;
  email: string;
  signedOut: boolean;
  conflict: boolean;
  bot: boolean;
  autoRelogin?: boolean;
  reloginAt?: number;
  sync?: { running: boolean; lastOkAt?: number; ended?: boolean; failing?: boolean; copying?: boolean };
}

export type LineAccountsResult =
  | { ok: true; accounts: LineAccountView[]; scope: string; message?: string; notice?: string; pcOff?: boolean; unavailable?: boolean }
  | { ok: false; message: string };

export type LineLoginState = 'starting' | 'qr' | 'pin' | 'syncing' | 'done' | 'failed' | 'expired' | 'cancelled';

export interface LineLoginResult {
  ok: boolean;
  session?: string;
  state?: LineLoginState;
  qrUrl?: string;
  pin?: string;
  account?: string;
  message?: string;
}

export interface LineLoginStart {
  method: 'qr' | 'password';
  email?: string;
  password?: string;
}

export interface LineSettingsSnapshot {
  enabled: boolean;
  hasChannelAccessToken: boolean;
  channelAccessTokenPreview: string;
  hasChannelSecret: boolean;
  channelSecretPreview: string;
  port: number;
  pairing: LinePairingSnapshot;
  permissions: Record<string, BotGrant[]>;
  defaultGrants: BotGrant[];
  webhookPath: string;
  llmDirect: BotLlmDirectConfig;
  runtime: LineRuntimeSnapshot;
}

export interface LineCredentialsUpdate {
  channelAccessToken: string;
  channelSecret: string;
}

export type SocketBotPlatform = 'discord' | 'slack' | 'lineSelf';
export const SOCKET_BOT_PLATFORMS: readonly SocketBotPlatform[] = ['discord', 'slack', 'lineSelf'] as const;

export function isSocketBotPlatform(value: string): value is SocketBotPlatform {
  return (SOCKET_BOT_PLATFORMS as readonly string[]).includes(value);
}

export const SOCKET_BOT_SECRET_FIELDS = {
  discord: ['botToken'],
  slack: ['botToken', 'appToken'],
  lineSelf: [],
} as const satisfies Record<SocketBotPlatform, readonly string[]>;

export type SocketBotSecretField = typeof SOCKET_BOT_SECRET_FIELDS[SocketBotPlatform][number];

export type SecretSocketBotPlatform = Exclude<SocketBotPlatform, 'lineSelf'>;

export function hasSocketBotSecrets(platform: SocketBotPlatform): platform is SecretSocketBotPlatform {
  return SOCKET_BOT_SECRET_FIELDS[platform].length > 0;
}

export type SocketBotRuntimeStatus = BotRuntimeStatus;

export interface SocketBotAccountInfo {
  id: string;
  name: string;
  inviteUrl?: string;
  workspace?: string;
}

export interface SocketBotRuntimeSnapshot {
  platform: SocketBotPlatform;
  status: SocketBotRuntimeStatus;
  errorMessage?: string;
  account?: SocketBotAccountInfo;
  updatedAt: string;
}

export interface SocketBotSettingsSnapshot {
  platform: SocketBotPlatform;
  enabled: boolean;
  secrets: Partial<Record<SocketBotSecretField, { has: boolean; preview: string }>>;
  pairing: { pendingCodes: PendingPairingCode[]; pairedUsers: LinePairedUser[] };
  permissions: Record<string, BotGrant[]>;
  defaultGrants: BotGrant[];
  llmDirect: BotLlmDirectConfig;
  runtime: SocketBotRuntimeSnapshot;
}

export type SocketBotActionResult =
  | { ok: true; snapshot: SocketBotSettingsSnapshot }
  | { ok: false; message: string; snapshot?: SocketBotSettingsSnapshot };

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
  placeholderTitle?: string;
  sendId?: string;
  sessionKey?: string;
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

export type CaptureFormat = 'png' | 'webp' | 'pdf';
export type CaptureMode = 'save' | 'copy';
export type CardTheme = 'light' | 'dark';

export type CardLayout = 'document' | 'bubble';

export type CaptureRange = 'all' | 'last';

export const CAPTURE_WIDTHS = [720, 1000, 1200] as const;

export const CAPTURE_WIDTH_LABEL_KEYS: Record<number, string> = {
  720: 'capture.size.phone',
  1000: 'capture.size.standard',
  1200: 'capture.size.wide',
};

export function captureWidthLabelKey(width: number): string {
  return CAPTURE_WIDTH_LABEL_KEYS[width] ?? 'capture.size.standard';
}

export function snapCaptureWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_CAPTURE_WIDTH;
  return CAPTURE_WIDTHS.reduce((best, value) =>
    Math.abs(value - width) < Math.abs(best - width) ? value : best);
}

export const DEFAULT_CAPTURE_MARGIN = 40;
export const MAX_CAPTURE_MARGIN = 120;
export const CAPTURE_MARGIN_STEP = 10;
export const CAPTURE_MARGIN_MARKS = [0, 40, 80, 120] as const;

export function clampCaptureMargin(margin: unknown): number {
  const value = typeof margin === 'number' ? margin : Number.NaN;
  if (!Number.isFinite(value)) return DEFAULT_CAPTURE_MARGIN;
  return Math.max(0, Math.min(MAX_CAPTURE_MARGIN, Math.round(value)));
}

export const MIN_CARD_OPACITY = 40;
export const MAX_CARD_OPACITY = 100;
export const CARD_OPACITY_STEP = 5;
export const CARD_OPACITY_MARKS = [40, 60, 80, 100] as const;
export const DEFAULT_CARD_OPACITY = 95;

export function clampCardOpacity(opacity: unknown): number {
  const value = typeof opacity === 'number' ? opacity : Number.NaN;
  if (!Number.isFinite(value)) return DEFAULT_CARD_OPACITY;
  return Math.max(MIN_CARD_OPACITY, Math.min(MAX_CARD_OPACITY, Math.round(value)));
}

export const DEFAULT_CAPTURE_WIDTH = 1000;
export const MIN_CAPTURE_WIDTH = 600;
export const MAX_CAPTURE_WIDTH = 1200;

export const MAX_CAPTURE_ENCODED_HEIGHT = 16_383;

export function printPageSlack(logicalHeight: number): number {
  return Math.ceil(Math.max(0, logicalHeight) * 0.01) + 8;
}

export interface CaptureHeightVerdict {
  ok: boolean;
  encodedHeight: number;
  limit: number;
  suggestedWidth: number | null;
}

export function checkCaptureHeight(
  format: CaptureFormat,
  logicalHeight: number,
  pixelRatio: number,
  width: number,
): CaptureHeightVerdict {
  const ratio = Number.isFinite(pixelRatio) && pixelRatio >= 1 ? pixelRatio : 1;
  const encodedHeight = Math.ceil(Math.max(0, logicalHeight) * ratio);
  const limit = MAX_CAPTURE_ENCODED_HEIGHT;
  if (format === 'pdf' || encodedHeight <= limit) {
    return { ok: true, encodedHeight, limit, suggestedWidth: null };
  }
  return {
    ok: false,
    encodedHeight,
    limit,
    suggestedWidth: widerCaptureWidth(width, encodedHeight, limit),
  };
}

function widerCaptureWidth(width: number, encodedHeight: number, limit: number): number | null {
  const needed = (width * encodedHeight * 1.1) / limit;
  return CAPTURE_WIDTHS.find((value) => value > width && value >= needed) ?? null;
}

export {
  SHARE_EXPIRE_VALUES, DEFAULT_SHARE_INSTANCE, DEFAULT_INSTANCE_EXPIRES,
  clampShareExpire, isShareExpire, normalizeShareExpireList, resolveShareExpires,
} from './shareExpire';
export type { ShareExpire, ShareExpireCache } from './shareExpire';

export interface ShareSettings {
  instanceUrl: string;
  expire: ShareExpire;
  burnAfterReading: boolean;
  consentedAt: string;
  instanceExpires: ShareExpireCache | null;
}

export interface ShareLinkRequest {
  markdown: string;
  expire: ShareExpire;
  burnAfterReading: boolean;
}

export const SHARE_CONSENT_KEYS = [
  'share.consent.thirdParty',
  'share.consent.encrypted',
  'share.consent.anyoneWithLink',
  'share.consent.expires',
  'share.consent.browserCeiling',
] as const;
export type ShareConsentKey = (typeof SHARE_CONSENT_KEYS)[number];

export type ShareErrorCode =
  | 'unreachable'
  | 'rejected'
  | 'blocked'
  | 'empty'
  | 'noConsent'
  | 'unknown';

export interface ShareLinkResult {
  ok: boolean;
  url?: string;
  deleteUrl?: string;
  error?: ShareErrorCode;
  detail?: string;
}

export interface CaptureSettings {
  palette: string;
  backgroundStyle: string;
  direction: string;
  showPrompt: boolean;
  showProvider: boolean;
  showTimestamp: boolean;
  showTokens: boolean;
  format: CaptureFormat;
  cardLayout: CardLayout;
  range: CaptureRange;
  width: number;
  margin: number;
  cardOpacity: number;
  pixelRatio: number;
  zip: boolean;
}

export type QuickExportFormat = CaptureFormat | 'text';

export interface QuickExportSettings {
  hotkey: string;
  format: QuickExportFormat;
  zip: boolean;
}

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

export interface PanelHeight {
  panel: number;
  total: number;
}

export interface ExportPromptPayload {
  defaultName: string;
  notice?: string;
  format: QuickExportFormat;
  zip: boolean;
  width: number;
  margin: number;
  cardOpacity: number;
  palette: string;
  backgroundStyle: CaptureBackgroundStyle;
  direction: string;
  pixelRatio: number;
  theme: Theme;
  preview: ExportPromptPreview | null;
  strings: {
    title: string;
    fileName: string;
    zip: string;
    size: string;
    copy: string;
    save: string;
    cancel: string;
    theme: string;
    margin: string;
    cardOpacity: string;
    aiName: string;
    aiNameMenu: string;
    tooTall: CaptureTooTallTemplates;
    share: ExportPromptShareStrings;
  };
  sizes: Array<{ value: number; label: string }>;
  backgroundStyles: Array<{ value: CaptureBackgroundStyle; label: string }>;
  naming: ExportNaming | null;
  share: ExportPromptShareState;
}

export interface ExportPromptPreview {
  payload: MarkdownCapturePayload;
  markdownLabels?: MarkdownLabels;
  readingFont?: 'default' | 'serif';
}

export interface CaptureTooTallTemplates {
  over: string;
  switch: string;
  widen: string;
}

export function captureTooTallNotice(
  verdict: CaptureHeightVerdict,
  format: CaptureFormat,
  templates: CaptureTooTallTemplates,
): string {
  const over = fillTemplate(templates.over, {
    format: format.toUpperCase(),
    limit: String(verdict.limit),
    height: String(verdict.encodedHeight),
  });
  const hint = verdict.suggestedWidth === null
    ? templates.switch
    : fillTemplate(templates.widen, { width: String(verdict.suggestedWidth) });
  return over + (/[。！？]$/.test(over) ? '' : ' ') + hint;
}

export interface ExportNameModel {
  url: string;
  label: string;
  byokType?: ByokProviderType;
}

export interface ExportNaming {
  sections: Array<{ label: string | null; models: ExportNameModel[] }>;
  modelUrl: string;
}

export interface ExportNameRequest {
  id: number;
  providerUrl: string;
}

export type ExportNameResult = { id: number; name: string } | { id: number; error: string };

export interface ExportPromptShareStrings {
  format: string;
  instance: string;
  expire: string;
  burn: string;
  create: string;
  creating: string;
  consentIntro: string;
  consentAccept: string;
}

export interface ExportPromptShareState {
  consented: boolean;
  instanceHost: string;
  expire: ShareExpire;
  burnAfterReading: boolean;
  expires: Array<{ value: ShareExpire; label: string }>;
  consentPoints: Array<{ key: ShareConsentKey; text: string }>;
}

export interface ShareResultState {
  url: string;
  revoked: boolean;
  burned: boolean;
  error: string;
  strings: {
    hint: string;
    copied: string;
    open: string;
    burnBlocked: string;
    revoke: string;
    revoked: string;
    done: string;
  };
}

export type ShareResultAction = 'revoke' | 'open' | 'done';

export type CaptureExportAction = 'copy' | 'save';

export interface CaptureExportChoice {
  kind: 'capture';
  fileName: string;
  format: CaptureFormat;
  zip: boolean;
  width: number;
  margin: number;
  cardOpacity: number;
  palette: string;
  backgroundStyle: CaptureBackgroundStyle;
  action: CaptureExportAction;
}

export interface ShareExportChoice {
  kind: 'share';
  expire: ShareExpire;
  burnAfterReading: boolean;
  consentAccepted: boolean;
}

export type ExportPromptChoice = CaptureExportChoice | ShareExportChoice;

export function captureRidesAsImage(format: string, zip: boolean): boolean {
  return !zip && format === 'png';
}

const CAPTURE_FORMATS: readonly CaptureFormat[] = ['png', 'webp', 'pdf'];

export interface ExportChoiceFallback {
  format: QuickExportFormat;
  zip: boolean;
  width: number;
  margin: number;
  cardOpacity: number;
  palette: string;
  backgroundStyle: CaptureBackgroundStyle;
  expire: ShareExpire;
  burnAfterReading: boolean;
}

export function normalizeExportChoice(
  raw: unknown,
  fallback: ExportChoiceFallback,
): ExportPromptChoice | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<CaptureExportChoice> & Partial<ShareExportChoice>;

  if (value.kind === 'share') {
    return {
      kind: 'share',
      expire: SHARE_EXPIRE_VALUES.includes(value.expire as ShareExpire)
        ? (value.expire as ShareExpire)
        : fallback.expire,
      burnAfterReading: typeof value.burnAfterReading === 'boolean'
        ? value.burnAfterReading
        : fallback.burnAfterReading,
      consentAccepted: value.consentAccepted === true,
    };
  }

  return {
    kind: 'capture',
    fileName: typeof value.fileName === 'string' ? value.fileName.trim() : '',
    format: CAPTURE_FORMATS.includes(value.format as CaptureFormat)
      ? (value.format as CaptureFormat)
      : captureFormatOf(fallback.format),
    zip: typeof value.zip === 'boolean' ? value.zip : fallback.zip,
    width: (CAPTURE_WIDTHS as readonly number[]).includes(value.width as number)
      ? (value.width as number)
      : snapCaptureWidth(fallback.width),
    margin: typeof value.margin === 'number'
      ? clampCaptureMargin(value.margin)
      : clampCaptureMargin(fallback.margin),
    cardOpacity: clampCardOpacity(typeof value.cardOpacity === 'number' ? value.cardOpacity : fallback.cardOpacity),
    palette: CAPTURE_PALETTES.some((entry) => entry.key === value.palette)
      ? (value.palette as string)
      : fallback.palette,
    backgroundStyle: captureBackgroundStyleOf(value.backgroundStyle) ?? fallback.backgroundStyle,
    action: value.action === 'save' ? 'save' : 'copy',
  };
}

export function captureFormatOf(format: QuickExportFormat): CaptureFormat {
  return format === 'text' ? 'png' : format;
}

export interface CaptureTurn {
  prompt: string;
  response: string;
  provider?: string;
  timestamp?: string;
  tokens?: string;
}

export interface MarkdownCapturePayload {
  title: string;
  prompt: string;
  content: string;
  summary: string;
  provider: string;
  timestamp: string;
  turns?: CaptureTurn[];
  tokensTotal?: string;
}

export interface MarkdownCaptureOptions {
  mode: CaptureMode;
  format: CaptureFormat;
  fileName?: string;
  showPrompt: boolean;
  showContent: boolean;
  showProvider: boolean;
  showTimestamp: boolean;
  showTokens: boolean;
  width: number;
  margin?: number;
  cardOpacity?: number;
  background: string;
  cardTheme: CardTheme;
  cardLayout: CardLayout;
  pixelRatio: number;
  zip: boolean;
}

export interface MarkdownCaptureRequest {
  payload: MarkdownCapturePayload;
  options: MarkdownCaptureOptions;
  markdownLabels?: MarkdownLabels;
  readingFont?: 'default' | 'serif';
}

export interface MarkdownCaptureResult {
  ok: boolean;
  filePath?: string;
  error?: string;
  canceled?: boolean;
}

export type MarkdownExportResult = MarkdownCaptureResult;

export type BatchCaptureFormat = 'pdf' | 'png';

export interface BatchCaptureItem {
  name: string;
  fileStem: string;
  request: MarkdownCaptureRequest;
}

export interface BatchCaptureProgress {
  done: number;
  total: number;
  failed: number;
}

export interface BatchCaptureFailure {
  name: string;
  reason: 'tooTall' | 'error';
  detail?: string;
}

export interface BatchCaptureResult {
  status: 'done' | 'stopped' | 'canceled' | 'busy';
  folder?: string;
  saved: number;
  failed: BatchCaptureFailure[];
}

export interface ZipExportResult {
  ok: boolean;
  canceled?: boolean;
  filePath?: string;
  count?: number;
  error?: string;
}

export type SkillType = 'shell' | 'run' | 'js' | 'browser' | 'browser_open' | 'browser_js' | 'browser_close' | 'llm' | 'clipboard' | 'delay' | 'notify' | 'capture' | 'share' | 'bot' | 'rss' | 'stop' | 'comment' | 'scraper' | 'search' | 'research' | 'gmap_reviews' | 'line_read' | 'line_send' | 'telegram_read' | 'mcp' | 'loop' | 'end_loop' | 'if' | 'end_if' | 'on_change' | 'sysinfo' | 'http' | 'youtube' | 'youtube_subs' | 'youtube_info' | 'youtube_download' | 'sticker_store' | 'x_posts' | 'x_thread' | 'x_trends' | 'x_media' | 'ptt_board' | 'power' | 'restart_app' | 'file_write' | 'file_read' | 'file_list' | 'file_delete' | 'file_download' | 'email_send' | 'text' | 'translate' | 'stock' | 'forex' | 'weather' | 'air_quality' | 'calendar' | 'mail_fetch' | 'almanac' | 'tw_invoice' | 'app_store' | 'price_search' | 'random' | 'break' | 'continue';

export interface SkillInstance {
  id: string;
  type: SkillType;
  label: string;
  config: Record<string, string>;
  outputKey: string;
  color?: FlowStepColor;
}

export const TRIGGER_TYPES = ['hotkey', 'cron', 'manual', 'bot', 'chat', 'system', 'file', 'message'] as const;
export type TriggerType = typeof TRIGGER_TYPES[number];

export type MessageSourcePlatform = 'lineSelf' | 'telegram';
export const MESSAGE_SOURCE_PLATFORMS: readonly MessageSourcePlatform[] = ['lineSelf', 'telegram'] as const;

export const SYSTEM_EVENTS = ['signin', 'startup', 'resume', 'unlock', 'lock'] as const;
export type SystemEvent = typeof SYSTEM_EVENTS[number];
export type SystemOccurrence = Exclude<SystemEvent, 'signin'>;

export type BotPlatform = 'telegram' | 'line' | SocketBotPlatform;
export const BOT_PLATFORMS: readonly BotPlatform[] = ['telegram', 'line', ...SOCKET_BOT_PLATFORMS] as const;
export const BOT_PLATFORM_NAMES: Readonly<Record<BotPlatform, string>> = {
  telegram: 'Telegram',
  line: 'LINE',
  discord: 'Discord',
  slack: 'Slack',
  lineSelf: 'LINE PC',
} as const;

export function isBotPlatform(value: string): value is BotPlatform {
  return (BOT_PLATFORMS as readonly string[]).includes(value);
}

export function parseBotPlatform(value: string | undefined): BotPlatform | null {
  const wanted = (value ?? '').trim().toLowerCase();
  return BOT_PLATFORMS.find((platform) => platform.toLowerCase() === wanted) ?? null;
}
export type ScheduleMode = 'interval' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'once';

export interface TriggerConfig {
  type: TriggerType;
  keys?: string;
  cronExpression?: string;
  scheduleMode?: ScheduleMode;
  intervalValue?: number;
  intervalUnit?: 'minutes' | 'hours';
  weekdays?: number[];
  scheduleHour?: number;
  scheduleMinute?: number;
  repeatWithinDay?: boolean;
  repeatEveryValue?: number;
  repeatEveryUnit?: 'minutes' | 'hours';
  endHour?: number;
  endMinute?: number;
  intervalMinuteOffset?: number;
  monthDays?: number[];
  scheduleMonth?: number;
  scheduleDay?: number;
  onceDate?: string;
  catchUpMissed?: boolean;
  deleteAfterRun?: boolean;
  botCommand?: string;
  botCommandDescription?: string;
  botInputVariable?: string;
  botAccess?: 'all' | 'users' | 'admins';
  botAllowedUserIds?: string[];
  chatCommand?: string;
  chatCommandDescription?: string;
  chatInputVariable?: string;
  systemEvent?: SystemEvent;
  watchFolder?: string;
  watchPattern?: string;
  watchSubfolders?: boolean;
  messagePlatform?: MessageSourcePlatform;
  messageChats?: string[];
  messageKeyword?: string;
}

export interface SchedulePreview {
  runs: string[];
  expression: string;
  expired?: boolean;
  error?: string;
}

export type FlowVariableType =
  | 'text' | 'number' | 'select' | 'chat' | 'lineChat' | 'folder' | 'file' | 'feed' | 'url';

export const FLOW_VARIABLE_TYPES: readonly FlowVariableType[] =
  ['text', 'number', 'select', 'chat', 'lineChat', 'folder', 'file', 'feed', 'url'] as const;

export interface FlowVariableOption {
  value: string;
  label: string;
}

export interface FlowVariable {
  key: string;
  type: FlowVariableType;
  label: string;
  question?: string;
  hint?: string;
  value: string;
  required?: boolean;
  options?: FlowVariableOption[];
  min?: string;
  max?: string;
  multiline?: boolean;
  placeholder?: string;
  pickTarget?: 'title' | 'link' | 'list';
  pickUrlKey?: string;
  pickWriteKeys?: { title?: string; link?: string };
  hiddenInSetup?: boolean;
  platformKey?: string;
}

export interface FlowDefinition {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  trigger: TriggerConfig;
  extraTriggers?: TriggerConfig[];
  variables?: FlowVariable[];
  steps: SkillInstance[];
  createdAt: string;
  updatedAt: string;
  publicWebOnly?: boolean;
}

export const FLOW_EXPORT_TYPE = 'flow-export';
export const LEGACY_FLOW_EXPORT_TYPE = 'agentflow-export';

export type FlowStepStatus = 'pending' | 'running' | 'completed' | 'error' | 'skipped';

export type FlowStepNote = 'stopped' | 'stoppedItem' | 'aborted' | 'break' | 'continue' | 'notInLoop';

export interface FlowExecutionLog {
  flowId: string;
  stepId: string;
  stepIndex: number;
  status: FlowStepStatus;
  output?: string;
  error?: string;
  displayError?: string;
  note?: FlowStepNote;
  timestamp: string;
}

export interface FlowExecutionResult {
  displayText?: string;
  flowId: string;
  success: boolean;
  outputs: Record<string, string>;
  error?: string;
  displayError?: string;
  completedSteps: number;
  totalSteps: number;
  completedAt: string;
  aborted?: boolean;
  tokenUsage?: TokenUsage;
  finalOutput?: string;
  lastLlmProvider?: string;
  titleHint?: string;
  softFailures?: number;
  softFailureError?: string;
  buttons?: FlowButton[];
  savedFiles?: string[];
  chatMedia?: string[];
  postCard?: string;
  needsDownloadTools?: boolean;
  toAgent?: string;
}

export interface FlowButton {
  label: string;
  input: string;
  image?: string;
  url?: string;
  rowStart?: boolean;
}

export interface ChatCommandResult {
  result: FlowExecutionResult;
  filePath?: string;
}

export const BUILTIN_NEW_COMMAND = 'new';
export const BUILTIN_NEW_FLOW_ID = '__builtin:new__';
export const BUILTIN_NEW_ALIAS = 'clear';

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

export const AGENT_ASK_TOOL = 'ask_user';

export const AGENT_NOTE_TOOL = 'user_note';

export interface AgentCommandResult {
  success: boolean;
  error?: string;
  filePath?: string;
  question?: string;
  choices?: string[];
  runId?: string;
  mcpServerIds?: string[];
  usedWeb?: boolean;
  unreadNotes?: string[];
}

export interface AgentActionSummary {
  step: number;
  server: string;
  tool: string;
  label: string;
  at: string;
  verdict: 'ready' | 'blocked';
  reasons?: { code: string; message: string }[];
  confirmed?: 'auto' | 'approved' | 'denied';
  outcome?: string;
  summary?: string;
  verification?: { status: string; evidence: string };
}

export interface AgentSubagentStep {
  tool: string;
  param?: string;
  doing?: string;
  status?: 'ok' | 'error';
  notRun?: 'limit';
  callKey?: string;
}

export interface AgentTurnRecord {
  index: number;
  turn?: number;
  thought: string;
  doing?: string;
  subagentSteps?: AgentSubagentStep[];
  tool: string;
  config: Record<string, string>;
  callKey?: string;
  observation: string;
  status: 'ok' | 'error';
  notRun?: 'limit';
  at?: string;
  modelMs?: number;
  queuedMs?: number;
  toolMs?: number;
  research?: ResearchProgress;
}

export type AgentRunStatus = 'running' | 'failed' | 'cancelled' | 'done' | 'awaiting';

export type AgentCompletion =
  | { status: 'complete' }
  | { status: 'partial'; reason: 'unfinished' | 'limit'; missing?: string };

export interface AgentReplyContext {
  from: string;
  text: string;
  self?: boolean;
  asker?: true;
  media?: string;
}

export interface AgentChatLine {
  from: string;
  text: string;
  at?: string;
  asker?: true;
  replied?: true;
}

export interface AgentLinkedPage {
  url: string;
  title: string;
  text: string;
  truncated: boolean;
  failure?: string;
  archived?: { day: string; url: string };
}

export interface BotPageForward {
  link: string;
  images: string[];
  opening: string;
  body: string;
  closing: string;
}

export interface PlaceCard {
  link: string;
  title: string;
  text: string;
  cover?: string;
  actions: PlaceAction[];
}

export interface AnswerVideoList {
  before: string;
  text: string;
  plain: string;
  buttons: FlowButton[];
}

export interface AgentRunState {
  videoList?: string;
  pendingLyrics?: string[];
  runId: string;
  goal: string;
  providerUrl: string;
  conversationPath?: string;
  conversationId?: string;
  attachments?: string[];
  replyTo?: AgentReplyContext;
  recentChat?: AgentChatLine[];
  chatRecap?: true;
  linkedPage?: AgentLinkedPage;
  withheldConnectors?: string[];
  workingCopies?: string[];
  mcpServerIds?: readonly string[];
  knowledgeIds?: readonly string[];
  knowledgeOnly?: true;
  knowledgeFiles?: Readonly<Record<string, readonly string[]>>;
  mcpCommandName?: string;
  web?: boolean;
  botScope?: 'chat' | 'agent';
  connectors?: 'none';
  botGrants?: { web: boolean; local: boolean; shell?: boolean; manage?: boolean; connectors: 'all' | 'none' | string[]; knowledge?: 'all' | 'none' | string[] };
  status: AgentRunStatus;
  maxTurns?: number;
  intent?: { change: string[]; content: string };
  plan?: { steps: string[]; done: number[] };
  evidence?: { facts: unknown[]; actions: AgentActionSummary[] };
  pictures?: string[];
  documents?: string[];
  flows?: { id: string; name: string }[];
  pendingFlow?: AgentPendingFlow;
  turns: AgentTurnRecord[];
  result?: { title: string; content: string; completion?: AgentCompletion };
  error?: string;
  errorDetail?: string;
  failure?: AgentRunFailureRecord;
  usage?: { input: number; output: number; exact: boolean; cached?: number };
  metricCounted?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AgentRunFailureRecord {
  kind: string;
  status?: number;
}

export interface AgentRunSummary {
  runId: string;
  goal: string;
  providerUrl: string;
  conversationPath?: string;
  status: AgentRunStatus;
  turns: number;
  updatedAt: string;
}

export type AgentStageLabel =
  | 'planning' | 'analyzing' | 'repairing'
  | 'repeated'
  | 'confirming' | 'verifying'
  | 'held'
  | 'discovering' | 'building'
  | 'indexing';

export type AgentTraceEvent =
  | { kind: 'started'; at: number }
  | { kind: 'thinking'; turn: number; provider?: string }
  | { kind: 'tool'; turn: number; tool: string; config: Record<string, string>; thought?: string; doing?: string }
  | { kind: 'plan'; steps: string[]; done: number[] }
  | { kind: 'stage'; turn: number; label: AgentStageLabel; detail?: string }
  | { kind: 'answered'; turn: number }
  | { kind: 'subagent'; turn: number; step: AgentSubagentStep; subagentStep?: number }
  | { kind: 'research'; turn: number; progress: ResearchProgress; subagentStep?: number }
  | { kind: 'observation'; turn: number; tool: string; status: 'ok' | 'error'; preview: string; notRun?: 'limit' }
  | { kind: 'synthesizing' }
  | { kind: 'done'; title: string }
  | { kind: 'question'; question: string; choices?: string[] }
  | { kind: 'failed'; error: string }
  | { kind: 'cancelled' };

export interface AgentTracePayload {
  runId: string;
  event: AgentTraceEvent;
}

export type FlowBuildFailureReason = 'invalid_output';

export type FlowGenerationResult =
  | { ok: true; flow: FlowDefinition }
  | { ok: false; error: string; reason?: FlowBuildFailureReason };

export interface FlowAssessment {
  skills: string[];
  trigger: TriggerType;
  outline: string[];
  gaps: string[];
  questions: string[];
  verdict: 'full' | 'partial' | 'none';
}

export type FlowAssessResult =
  | { ok: true; assessment: FlowAssessment }
  | { ok: false; error: string; reason?: FlowBuildFailureReason };

export const FLOW_BUILD_PHASES = ['understand', 'discover', 'plan', 'build', 'verify'] as const;

export type FlowBuildPhase = typeof FLOW_BUILD_PHASES[number];

export type FlowSetupNeed = 'bot' | 'email' | 'line' | 'ytdl' | 'calendar' | 'mailbox' | 'telegram';

export interface FlowBuildBlocker {
  skill: SkillType;
  need: FlowSetupNeed;
}

export type FlowBuildIssueKind =
  | 'blank'
  | 'failsoft'
  | 'setup'
  | 'recipient'
  | 'broadcast'
  | 'tooManyRecipients'
  | 'variable'
  | 'linePc'
  | 'lineUnavailable'
  | 'shellVariable';

export interface FlowBuildIssue {
  kind: FlowBuildIssueKind;
  step: number;
  skill: SkillType;
  detail: string;
}

export interface FlowBuildReport {
  skills: SkillType[];
  steps: number;
  trigger: TriggerType;
  issues: FlowBuildIssue[];
  gaps: string[];
}

export type FlowBuildEvent =
  | { kind: 'phase'; phase: FlowBuildPhase; status: 'active' | 'done' | 'failed'; detail?: string }
  | { kind: 'provider'; label: string }
  | { kind: 'tools'; skills: SkillType[]; blocked: FlowBuildBlocker[] }
  | { kind: 'outline'; outline: string[] }
  | { kind: 'questions'; questions: string[] }
  | { kind: 'done'; report: FlowBuildReport; flowName: string }
  | {
    kind: 'failed'; phase: FlowBuildPhase; error: string; reason?: FlowBuildFailureReason;
    blocked?: FlowBuildBlocker[];
  };

export interface FlowBuildPayload {
  buildId: string;
  event: FlowBuildEvent;
}

export interface FlowClarification {
  question: string;
  answer: string;
}

export interface FlowBuildRequestPayload {
  description: string;
  buildId: string;
  answers?: FlowClarification[];
  providerUrl?: string;
}

export type FlowBuildOutcome =
  | { status: 'created'; flow: FlowDefinition; report: FlowBuildReport }
  | { status: 'questions'; questions: string[] }
  | {
    status: 'failed'; phase: FlowBuildPhase; error: string; reason?: FlowBuildFailureReason;
    blocked?: FlowBuildBlocker[];
  };

export interface AgentFlowStepRef {
  label: string;
  type: string;
}

export type AgentPendingFlowHold = 'sensitive' | 'ownerData' | 'ownerActs' | 'issues';

export interface AgentPendingFlow {
  mode: 'build' | 'edit';
  flow: FlowDefinition;
  issues: FlowBuildIssue[];
  off?: AgentPendingFlowHold;
  baseUpdatedAt?: string;
  diff?: Pick<AgentFlowEditSummary, 'added' | 'removed' | 'changed' | 'renamedFrom' | 'trigger'>;
  paused?: boolean;
}

export interface AgentFlowEditSummary {
  added: AgentFlowStepRef[];
  removed: AgentFlowStepRef[];
  changed: AgentFlowStepRef[];
  renamedFrom?: string;
  trigger: boolean;
  enabled: boolean;
  paused?: boolean;
}

export interface AgentFlowRecipient {
  kind: 'name' | 'everyone' | 'sender';
  name?: string;
}

export type AgentConfirmRequestData =
  | {
    kind: 'flow'; flowName: string; stepTypes: string[]; sensitiveTypes: string[];
    edit?: AgentFlowEditSummary;
    recipients?: AgentFlowRecipient[];
    runAt?: string;
  }
  | {
    kind: 'mcp';
    serverName: string;
    toolName: string;
    argsPreview: string;
    summary?: string;
    rows?: AgentConfirmRow[];
    allowAlways?: boolean;
    danger?: boolean;
  }
  | {
    kind: 'shell';
    command: string;
    interpreter: string;
    cwd: string;
    summary?: string;
    rows?: AgentConfirmRow[];
    alwaysFor?: string[];
    oneTimeAction?: string;
  };

export interface AgentConfirmRow {
  key: string;
  value: string;
  valueKey?: string;
  vars?: Record<string, string>;
}

export type AgentConfirmPayload = AgentConfirmRequestData & { id: string; runId?: string };

export type AgentConfirmChoice = 'approve' | 'approveAlways' | 'deny';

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
