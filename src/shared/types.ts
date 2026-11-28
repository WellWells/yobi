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

/** Display order everywhere providers are listed: the model menu, Settings, bot commands. */
export const PROVIDERS = ['gemini', 'claude', 'chatgpt', 'perplexity', 'deepseek'] as const;

export const AUTH_PROVIDERS = ['gemini', 'claude', 'chatgpt', 'perplexity', 'deepseek'] as const;
export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

/**
 * Sign-ins that are not model providers: sites a flow skill reads with the user's own account.
 * Each lives in its own session partition, never the AI worker's.
 */
export type SiteAccount = 'x' | SiteConnectorSite;
/** X, then the sign-in connectors (`siteConnectors.ts`) in row order. */
export const SITE_ACCOUNTS: readonly SiteAccount[] = ['x', ...SITE_CONNECTOR_ROWS.map((row) => row.site)];

export const SITE_ACCOUNT_LABELS: Record<SiteAccount, string> = {
  x: 'X',
  ...bySite((row) => row.label),
};

/** Something the person has to do before a site signed in to in their own browser (Netflix) can be read. */
export type SiteAccountIssue = BrowserSignInIssue;

export interface SiteAccountStatus {
  site: SiteAccount;
  loggedIn: boolean;
  /** Netflix: the name of the profile Yobi reads with. */
  profileName?: string;
  issue?: SiteAccountIssue;
}

/** A browser the Netflix card's menu offers. `value` is what is stored: `id:<catalog id>` or `path:<file>`. */
export interface NetflixBrowserOption {
  value: string;
  label: string;
  /** A data URL of the program's icon, or '' when the system gave none. */
  icon: string;
  /** Whether it plays Netflix: 'opt-in' = after switching Widevine on in it (Brave), 'no' = never (Chromium). */
  drm: 'yes' | 'opt-in' | 'no';
  custom: boolean;
}

export interface NetflixBrowserList {
  browsers: NetflixBrowserOption[];
  /** The option in use ('' when none was found). */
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

/**
 * The built-in commands a bot user can type. There is no `/agent`: every message the bot answers is
 * already an agent run.
 */
export const BOT_BUILTIN_COMMAND_KEYS = ['search'] as const;
export type BotBuiltinCommandKey = (typeof BOT_BUILTIN_COMMAND_KEYS)[number];

/** What a bot run does: answer as an agent (a message, or a model command such as `/gemini`), or `/search`. */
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

/**
 * A built-in provider's URL spelled exactly as `PROVIDER_URLS`, whatever its trailing slash; any
 * other URL unchanged. The renderer matches model options by exact URL.
 */
export function canonicalProviderUrl(url: string): string {
  const bare = url.replace(/\/+$/, '');
  return BUILTIN_PROVIDER_URLS.find((known) => known.replace(/\/+$/, '') === bare) ?? url;
}

/**
 * Moves a legacy duck.ai target (chat model, bot command, flow step) to Gemini, so the label and
 * the runner agree on where it goes.
 */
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

/**
 * Presets whose chat endpoint reads pictures sent as `image_url` parts, whichever model the key
 * names. The rest either have text-only models (DeepSeek, Cerebras) or vision only on some of
 * them (Qwen, Mistral, Groq), where a picture would fail the request instead of being read.
 */
const BYOK_IMAGE_PROVIDER_TYPES: ReadonlySet<ByokProviderType> = new Set([
  'openai', 'anthropic', 'gemini', 'xai', 'openrouter',
]);

export function byokTypeTakesImages(type: ByokProviderType): boolean {
  return BYOK_IMAGE_PROVIDER_TYPES.has(type);
}

/** How many requests one key may have in flight at once (Settings › AI models › key). */
export const BYOK_CONCURRENCY_MIN = 1;
export const BYOK_CONCURRENCY_MAX = 8;

/**
 * Presets with no free tier: every key is billed, and their lowest paid tier allows thousands of
 * requests a minute, so a key starts with a few at once. Free-tier presets (Gemini, Groq,
 * OpenRouter's free models…) allow a handful a minute and start at one.
 */
const BYOK_PAID_ONLY_PROVIDER_TYPES: ReadonlySet<ByokProviderType> = new Set(['openai', 'anthropic']);

export function defaultByokConcurrency(type: ByokProviderType): number {
  return BYOK_PAID_ONLY_PROVIDER_TYPES.has(type) ? 3 : 1;
}

/** A stored or typed count, or null when it is not a whole number in range. */
export function clampByokConcurrency(raw: unknown): number | null {
  const value = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  return Math.min(BYOK_CONCURRENCY_MAX, Math.max(BYOK_CONCURRENCY_MIN, value));
}

/** A key's count: what the user set, else its preset's default. */
export function resolveByokConcurrency(stored: unknown, type: ByokProviderType): number {
  return clampByokConcurrency(stored) ?? defaultByokConcurrency(type);
}

/** The labels of those presets, for the text that says which keys take pictures. */
export const BYOK_IMAGE_PROVIDER_LABELS = BYOK_PROVIDER_TYPES
  .filter(byokTypeTakesImages)
  .map((type) => BYOK_PROVIDER_TYPE_LABELS[type])
  .join(' / ');

/** Pictures per message on a key that takes them; each is re-encoded small, see `byokImages.ts`. */
export const BYOK_IMAGE_MAX_FILES = 5;

/** Google's own Gemini API host, the only BYOK endpoint that accepts a YouTube URL as video input. */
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
  /** Requests it may have in flight at once (`resolveByokConcurrency`). */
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
  /** Absent keeps what is saved. */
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

/** One saved key's answer to the Settings page's "Test all". */
export interface ByokKeyTestResult extends ByokTestResult {
  id: string;
}

/** Stable id/command of the in-process, opt-in LINE PC reader connector. */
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
  /** Slash command that drives this server on its own (`/notion`). Persisted so a rename cannot move it. */
  commandName?: string;
}

/**
 * The descriptor of a connector the app hosts itself: id `builtin-<slug>`, url `builtin://<slug>`,
 * slash command `/<slug>`. Built-ins are never saved in `config.mcpServers`, so this is rebuilt on
 * every read; `name` stays separate because it is not always the slug ('Taiwan Rail').
 */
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

/** The in-process LINE connector's descriptor (its row in `BUILTIN_CONNECTORS`). */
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
  /** Not connected, but using it (a command, a send that names it) connects it without a sign-in. */
  connectOnUse?: boolean;
}

/**
 * A tool as Settings lists it. Only the name a person reads: `title` (MCP's display name, or the
 * app's own wording for a built-in connector), else the tool id. The MCP `description` is written
 * for the model and never leaves the main process.
 */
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

/** What a conversation's right-click menu does with a file it shows. */
export type TurnFileAction = 'open' | 'openWith' | 'copy';

export interface ProviderAttachmentPolicy {
  maxFiles: number;
  /** The page's own per-file ceiling, when measured; larger files are refused before upload. */
  maxFileBytes?: number;
  /** Extensions Yobi otherwise offers that this page refuses (lower case, no dot). */
  refusedExtensions?: readonly string[];
}

export const PROVIDER_ATTACHMENT_POLICIES: Record<Provider, ProviderAttachmentPolicy> = {
  gemini: { maxFiles: 10 },
  chatgpt: { maxFiles: 10 },
  claude: { maxFiles: 10 },
  perplexity: { maxFiles: 0 },
  // chat.deepseek.com's own model config (`client/settings?scope=model`): 50 files per
  // message, 100 MiB each; its extension list has no HEIC/HEIF, RTF or OpenDocument.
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

/**
 * The providers that accept uploads, for the skill spec, the flow config hint and the bot's rejection
 * reply. Derived from the policies above so the disclosure cannot drift from what actually works.
 */
export const UPLOAD_CAPABLE_PROVIDER_LABELS = PROVIDERS
  .filter((provider) => PROVIDER_ATTACHMENT_POLICIES[provider].maxFiles > 0)
  .map((provider) => PROVIDER_LABELS[provider])
  .join(' / ');

/**
 * A macOS trackpad scroll gesture starting or ending in the main window (`IPC.TRACKPAD_GESTURE`).
 * Only these two phases cross IPC; the per-frame updates stay in main.
 */
export interface TrackpadGestureEvent {
  phase: 'begin' | 'end';
}

/**
 * A click on the macOS View menu's Actual Size / Zoom In / Zoom Out (`IPC.READING_ZOOM_COMMAND`):
 * they step the reading size like Ctrl/⌘ +/−/0 in chat; the page itself never zooms.
 */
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
  /** A socket platform's runtime changed; the payload names the platform. */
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
  /** Renderer → main: move conversation files to the outputs folder or a folder directly in it. */
  CONVERSATION_MOVE: 'file:conversation-move',
  /** Main → renderer, before the refreshed list: which paths became which (`ConversationMovedEvent`). */
  CONVERSATION_MOVED: 'file:conversation-moved',
  /** The folders directly inside outputs (`ConversationFolder[]`). */
  FOLDER_LIST: 'folder:list',
  FOLDER_CREATE: 'folder:create',
  FOLDER_RENAME: 'folder:rename',
  /** Moves the folder's conversations to Recently Deleted, then removes it when nothing else is left. */
  FOLDER_DELETE: 'folder:delete',
  /** Main → renderer after a folder was made, renamed or deleted: the new `ConversationFolder[]`. */
  FOLDER_LIST_CHANGED: 'folder:list-changed',
  GET_SIDEBAR_VIEW: 'ui:get-sidebar-view',
  UPDATE_SIDEBAR_VIEW: 'ui:update-sidebar-view',
  UPDATE_HOTKEY: 'hotkey:update',
  GET_HOTKEY: 'hotkey:get',
  GET_REGION_HOTKEY: 'region-hotkey:get',
  UPDATE_REGION_HOTKEY: 'region-hotkey:update',
  /** main → renderer: a boxed screen region is waiting; the renderer collects it with REGION_CAPTURE_TAKE. */
  REGION_CAPTURE_READY: 'region-capture:ready',
  REGION_CAPTURE_TAKE: 'region-capture:take',
  SET_HOTKEY_PAUSED: 'hotkey:set-paused',
  GET_SHORTCUTS: 'shortcuts:get',
  UPDATE_SHORTCUTS: 'shortcuts:update',
  GET_AI_URL: 'ai:get-url',
  UPDATE_AI_URL: 'ai:update-url',
  /** Main → renderer: the chat's default model changed outside Settings (the Yobi connector). */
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
  /** A chat `!` command: the shell and folder it would run in, running it, stopping it, its output as it runs. */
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
  /** Big-file uploads over MTProto: save / clear / test the my.telegram.org api_id and api_hash. */
  UPDATE_TELEGRAM_LARGE_UPLOAD: 'telegram:update-large-upload',
  CLEAR_TELEGRAM_LARGE_UPLOAD: 'telegram:clear-large-upload',
  TEST_TELEGRAM_LARGE_UPLOAD: 'telegram:test-large-upload',
  UPDATE_TELEGRAM_ALLOW_GROUP_COMMANDS: 'telegram:update-allow-group-commands',
  UPDATE_TELEGRAM_REPLACE_LINK_MESSAGE: 'telegram:update-replace-link-message',
  /** Replaces one paired Telegram / LINE account's grants (`BotSetPermissionsRequest`). */
  BOT_SET_PERMISSIONS: 'bot:set-permissions',
  /** Replaces what accounts are given when they pair (`BotSetDefaultGrantsRequest`). */
  BOT_SET_DEFAULT_GRANTS: 'bot:set-default-grants',
  BOT_SET_GROUP_PERMISSIONS: 'bot:set-group-permissions',
  BOT_SET_BLOCKED: 'bot:set-blocked',
  /** Pairs someone who asked in a private chat, without a code (`BotApprovePairingRequest`). */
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
  // Socket platforms (Discord, Slack): every call names its platform first.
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
  // Programs and actions `/agent` runs without asking. Only main adds to it (the confirmation's
  // "always allow"); Settings can read and remove, never add.
  AGENT_TRUSTED_COMMANDS_LIST: 'agent-trusted-commands:list',
  AGENT_TRUSTED_COMMANDS_REMOVE: 'agent-trusted-commands:remove',
  AGENT_TRUSTED_COMMANDS_CLEAR: 'agent-trusted-commands:clear',
  AGENT_TRUSTED_COMMANDS_CHANGED: 'agent-trusted-commands:changed',
  // Agent Skills (SKILL.md folders the `/agent` loop can load).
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
  /** The tools of one connector, for the flow editor's `mcp` step (connects it without a sign-in). */
  MCP_FLOW_TOOLS: 'mcp:flow-tools',
  NAVIGATE_SETTINGS: 'navigate:settings',
  SHOW_CLOSE_DIALOG: 'close-dialog:show',
  RESPOND_CLOSE_DIALOG: 'close-dialog:respond',
  AGENT_CONFIRM_SHOW: 'agent-confirm:show',
  AGENT_CONFIRM_RESPOND: 'agent-confirm:respond',
  /**
   * Main settled a confirmation the renderer still shows (timeout, cancel, window closed). Without it
   * the next request reuses the stale modal and a stray click can approve a command the user never read.
   */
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
  /** The flow sidebar's folders (`FlowFolder[]`); kept apart from the flows themselves. */
  FLOW_FOLDER_LIST: 'flow-folder:list',
  FLOW_FOLDER_CREATE: 'flow-folder:create',
  FLOW_FOLDER_RENAME: 'flow-folder:rename',
  /** Removes a folder; its flows go back to the top level. */
  FLOW_FOLDER_DELETE: 'flow-folder:delete',
  FLOW_FOLDER_MOVE: 'flow-folder:move',
  /** Main → renderer after any folder change: the new `FlowFolder[]`. */
  FLOW_FOLDERS_CHANGED: 'flow-folder:changed',
  /** 「全部執行」 on a folder: its flows one after another (`FlowFolderRunStartResult`). */
  FLOW_FOLDER_RUN: 'flow-folder:run',
  FLOW_FOLDER_RUN_STOP: 'flow-folder:run-stop',
  FLOW_FOLDER_RUN_LIST: 'flow-folder:run-list',
  /** Main → renderer while folder runs go: `FlowFolderRunState[]` (a just-ended one included once). */
  FLOW_FOLDER_RUN_CHANGED: 'flow-folder:run-changed',
  /** Sorting unfiled flows into folders: the model proposes, the user ticks what is filed. */
  FLOW_FOLDER_SORT_GET_MODEL: 'flow-folder:sort-get-model',
  FLOW_FOLDER_SORT_PROPOSE: 'flow-folder:sort-propose',
  FLOW_FOLDER_SORT_CANCEL: 'flow-folder:sort-cancel',
  FLOW_FOLDER_SORT_APPLY: 'flow-folder:sort-apply',
  FLOW_FOLDER_SORT_UNDO: 'flow-folder:sort-undo',
  FLOW_EXECUTE: 'flow:execute',
  FLOW_RUN_CHAT_COMMAND: 'flow:run-chat-command',
  /** `{ progressId, progress }`: where a long step of one chat command run is (a `StepProgress`). */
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
  /** Broadcast and invoke: ids of the flows whose watched folder (file trigger) is missing. */
  FLOW_WATCH_MISSING: 'flow:watch-missing',
  FLOW_WATCH_MISSING_GET: 'flow:watch-missing-get',
  FLOW_SETUP_BLOCKERS: 'flow:setup-blockers',
  FLOW_EXPORT: 'flow:export',
  FLOW_EXPORT_RESULT: 'flow:export-result',
  AGENT_RUN: 'agent:run',
  AGENT_TRACE: 'agent:trace',
  AGENT_CANCEL: 'agent:cancel',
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
  /** Shows a base's folder in the file manager, by the base's id (never a path from the renderer). */
  KB_OPEN_FOLDER: 'knowledge:open-folder',
  /** A base's files (disk joined with the index), by the base's id. */
  KB_FILES: 'knowledge:files',
  KB_FILE_DETAIL: 'knowledge:file-detail',
  KB_FILE_PREVIEW: 'knowledge:file-preview',
  /** The base page's content search: the index's ranking, no model (`KnowledgeSearchResult`). */
  KB_SEARCH: 'knowledge:search',
  /** Copies files (paths from a drop or the file picker) into a base's folder. */
  KB_IMPORT: 'knowledge:import',
  KB_PICK_FILES: 'knowledge:pick-files',
  /** Moves files of a base to the Recycle Bin, by relative path. */
  KB_DELETE_FILES: 'knowledge:delete-files',
  KB_OPEN_FILE: 'knowledge:open-file',
  /** Shows one file of a base selected in the file manager (same path check as opening it). */
  KB_REVEAL_FILE: 'knowledge:reveal-file',
  /** Queues files for an AI description with a chosen model; `KB_ANALYSIS` reports each one. */
  KB_ANALYZE: 'knowledge:analyze',
  KB_ANALYZE_CANCEL: 'knowledge:analyze-cancel',
  KB_AI_CLEAR: 'knowledge:ai-clear',
  KB_ANALYSIS: 'knowledge:analysis',
  /** main → renderer: one base's index status changed (`KbStatus`). */
  KB_STATUS: 'knowledge:status',
  /** main → renderer: the list of bases changed. */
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
  /** Someone asks to be paired with a bot, or a bot is added to a group awaiting approval. */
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

/** Per BYOK key. `cooldowns` counts rate-limit backoffs, which are not request failures. */
export interface KeyMetrics {
  requests: MetricCounts;
  tokens: TokenCounts;
  cooldowns: number;
}

/**
 * Two levels, kept separate: `runs` is what the user started (one queued chat task, one whole agent
 * run, one whole flow run), `requests` is how many times that reached a model. One `/agent` run is
 * one run and many requests; a flow with three llm steps is one run and three requests.
 */
export interface DomainMetrics {
  runs: MetricCounts;
  requests: MetricCounts;
  tokens: TokenCounts;
  keys: Record<string, KeyMetrics>;
}

/**
 * Uses of the Downloader for one site: a post forwarded or saved, a video downloaded, or a link of
 * that site it could not read. A Stop is not a use.
 */
export interface DownloadCounts {
  success: number;
  failure: number;
}

export interface DailyMetricCounts {
  chat: DomainMetrics;
  agent: DomainMetrics;
  flow: DomainMetrics;
  /** Every metered token, including calls made outside a run (e.g. flow authoring). */
  tokens: TokenCounts;
  keys: Record<string, KeyMetrics>;
  /** By link-site id. */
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
  /** YYYY-MM-DD of the first recorded day; empty until something is recorded. */
  since: string;
}

export interface FlowExecutionEvent {
  flowId: string;
  name: string;
  /** On the "ended" event only: how the run came out (the window announces it to a screen reader). */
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

export interface BackupImportResult {
  ok: boolean;
  restored: BackupCategoryId[];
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
}

export interface OutputFile {
  name: string;
  path: string;
  timestamp: string;
  preview: string;
  provider?: string;
  turns?: number;
  /** A Notion page kept in sync (`ThreadMeta.notion`), shown in the document view. */
  notion?: true;
  /** Pinned to the top of the sidebar (`ThreadMeta.pinned`); absent when not pinned. */
  pinned?: true;
  /** The folder in outputs it is in (the top one, for a file nested deeper); absent at the top level. */
  folder?: string;
  /** When the conversation began: the first turn's time, else `## Time`, else the file name's stamp. */
  createdAt?: string;
}

/** Pin or unpin conversations; main answers with how many files it changed. */
export interface ConversationPinRequest {
  paths: string[];
  pinned: boolean;
}

/** A conversation in Recently Deleted, as the renderer sees it: addressed by `trashId` only. */
export interface TrashedConversation {
  trashId: string;
  /** The H1, else the file name without `.md`. */
  title: string;
  /** Where restoring puts it back, relative to the outputs folder. */
  originalRelativePath: string;
  /** ISO time it was deleted. */
  deletedAt: string;
  /** ISO time the sweep deletes it for good. */
  expiresAt: string;
}

/** What deleting conversations did. */
export interface TrashResult {
  /** The batch now in Recently Deleted; restoring exactly these undoes the delete. */
  trashIds: string[];
  /** Files that could not be moved there. They stay until the user agrees to delete them for good. */
  failed: string[];
  /**
   * Files left where they are because something is writing to them (an answer on its way, a
   * translation): deleting one mid-send would make the answer land in a new file instead.
   */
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

/** One answer the user edited in place. `expected` is the answer the editor started from. */
export interface ResponseEditRequest {
  filePath: string;
  turnIndex: number;
  expected: string;
  response: string;
  /** Omitted = now; undo passes the turn's previous value, `null` for a turn never edited. */
  editedAt?: string | null;
}

/** `conflict`: the file no longer has the answer the editor started from. */
export type ResponseEditResult =
  | { ok: true; content: string }
  | { ok: false; reason: 'conflict' | 'missing' | 'failed' };

/**
 * Back to just before one question, to send it again edited; `expected` is that question as shown,
 * `text` the edited one (the conversation is named after it when the first question is edited).
 */
export interface PromptRewindRequest {
  filePath: string;
  turnIndex: number;
  expected: string;
  text: string;
}

/** `conflict`: the file no longer has the question the edit started from. */
export type PromptRewindResult =
  | { ok: true; content: string }
  | { ok: false; reason: 'conflict' | 'missing' | 'failed' };

/** What a drop of Markdown files onto the conversation list did, file by file. */
export interface ConversationImportResult {
  /** Copied into the outputs folder, in drop order. */
  imported: string[];
  /** Already in the list (dragged back in, or the same file dropped twice): opened, not copied. */
  existing: string[];
  /** Not a Markdown file. */
  skipped: number;
  /** Markdown, but unreadable, too large or not a file. */
  failed: number;
  files: OutputFile[];
}

/** Every place a secret is stored behind safeStorage. */
export type SecretScope = 'telegram' | 'line' | 'discord' | 'slack' | 'smtp' | 'byok' | 'mcp' | 'dataKey' | 'calendar';

/**
 * Where the user goes to re-enter a scope's secret, and what to call it. The label keys are
 * spelled out rather than built at the call site so the i18n key scan can see them used.
 * 'flow' is not a settings category: those two are configured inside flow steps.
 */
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
  /** Instance/server/key id when a scope holds several secrets; '' for singletons. */
  id: string;
  /** Field discriminator inside a scope, e.g. 'channelAccessToken'. */
  field: string;
  /** Name to show the user (BYOK instance, MCP server); '' when the scope speaks for itself. */
  label: string;
}

/**
 * 'intact'  — the OS key still decrypts our canary, so a failure is that one blob.
 * 'rotated' — the canary itself no longer decrypts: the whole key changed.
 * 'unknown' — no canary written yet (fresh install, or an upgrade from before canaries).
 */
export type SecretKeyState = 'intact' | 'rotated' | 'unknown';

export interface SecretHealth {
  keyState: SecretKeyState;
  /**
   * False means the OS keychain itself is out of reach right now (no libsecret, a locked or
   * denied macOS Keychain). The ciphertext is probably still fine, so this must never be
   * treated as a permanent loss and must never offer to delete anything.
   */
  encryptionAvailable: boolean;
  failures: SecretFailure[];
}

/** Identifies the one stored secret a delete request is aimed at. */
export interface SecretTarget {
  scope: SecretScope;
  id: string;
  field: string;
}

/** What the external editor opened from the composer (Ctrl+G) reports back. */
export type ComposerEditorEvent =
  | { kind: 'saved'; text: string }
  /** `text` is null when the file did not change since the composer last heard. */
  | { kind: 'closed'; text: string | null }
  | { kind: 'failed'; detail: string };

export type ComposerEditorEventPayload = ComposerEditorEvent & { id: string };

/**
 * Which editor Ctrl+G opens: '' follows VISUAL/EDITOR and then the system editor, 'system' is the
 * system editor regardless, 'custom' runs `externalEditorCommand`, anything else is a preset id
 * (`vscode`, `cursor`…) found on this machine.
 */
export type ExternalEditorChoice = string;

export interface ExternalEditorSettings {
  choice: ExternalEditorChoice;
  command: string;
  /** Presets found on this machine, plus the chosen one if it has gone missing. */
  editors: { id: string; label: string }[];
  /** What the automatic choice opens now, by name (`Visual Studio Code`, `vim`); null is the system editor. */
  autoName: string | null;
}

export interface UiNotificationPayload {
  title: string;
  body: string;
  level?: 'success' | 'info' | 'warning' | 'error';
  action?: {
    id: 'open-worker-window' | 'open-secret-settings' | 'open-site-verification' | 'open-bot-settings';
    label: string;
    /** `open-site-verification`: which site's verification window it opens. */
    site?: string;
  };
}

export interface UpdateAvailablePayload {
  version: string;
  releaseUrl: string;
  /** The app is fetching this update itself; false means the user downloads it. */
  autoDownload: boolean;
}

export type UpdateSource = 'store' | 'github';

/** `reconnecting` = it could not connect and is trying again on its own; `error` waits for the user. */
export type BotRuntimeStatus = 'idle' | 'starting' | 'running' | 'reconnecting' | 'error';

export type TelegramRuntimeStatus = BotRuntimeStatus | 'stopping';

/** A pending pairing code; Telegram and LINE share this one shape (`src/main/pairingCodes.ts`). */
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
  /** An unpaired person who addressed the bot: when last, how often, and in which chat (a group id, or their own id for a private chat). */
  lastUsedAt?: string;
  useCount?: number;
  lastUsedChatId?: string;
  /**
   * An unpaired person asked in a private chat to use the bot (ISO time): a manager may let them
   * in without a code. Cleared when they are paired or blocked.
   */
  pairingRequestedAt?: string;
  /**
   * When the managers were sent this request's card (ISO time). Unset while the request waits for
   * a day with allowance left; cleared with the request.
   */
  pairingCardAt?: string;
}

/** One group or multi-person chat the bot is in, with what it grants everyone in it. */
export interface BotAudienceGroup {
  id: string;
  title?: string;
  reachability: BotReachability;
  /** Empty while pending. */
  grants: BotGroupGrant[];
  /** Not allowed by the owner yet: the bot does nothing in this group, for anyone. */
  pending: boolean;
}

/** An unpaired person who addressed the bot. */
export interface BotAudienceUser {
  id: string;
  name: string;
  username?: string;
  lastUsedAt: string;
  useCount: number;
  /** A group's name, or '' for a private chat. */
  where: string;
  blocked: boolean;
  /** Asked in a private chat to use the bot and waits for a manager to allow it. */
  requested?: true;
}

/** The settings page's groups and "people who used the bot", for one platform. */
export interface BotAudienceSnapshot {
  groups: BotAudienceGroup[];
  users: BotAudienceUser[];
}

export interface BotProviderCommand {
  enabled: boolean;
  command: string;
}

/** The bot's default model: what answers a message that names no model. `''` follows the app's chat model. */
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
  /**
   * `getMe`'s `can_read_all_group_messages`: false while the bot's privacy mode is on, so a group
   * only reaches it by a mention (or by making it an admin there). Absent while it is not running.
   */
  readsAllGroupMessages?: boolean;
  errorMessage?: string;
  updatedAt: string;
}

export interface TelegramSettingsSnapshot {
  enabled: boolean;
  hasToken: boolean;
  tokenPreview: string;
  /** The my.telegram.org values for files over 50 MB. */
  largeUpload: TelegramLargeUploadSnapshot;
  allowGroupCommands: boolean;
  /** The answer to a link pasted alone takes that message's place (the message is deleted). */
  replaceLinkMessage: boolean;
  /** Per-account grants keyed by the stringified user id; no entry means no grants. */
  permissions: Record<string, BotGrant[]>;
  /** What an account is given when it pairs with a code. */
  defaultGrants: BotGrant[];
  llmDirect: BotLlmDirectConfig;
  runtime: TelegramRuntimeSnapshot;
  pairing: TelegramPairingState;
  channels: TelegramChannel[];
  /** The contact directory: the one store of people's and chats' names (unpairing keeps them). */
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

/** One pickable conversation for the line_read step's chat picker. */
export interface LineChatOption {
  id: string;
  name: string;
  type: string;
}

/**
 * `reason` is what the picker renders: 'disabled' earns a link to Settings, anything else is a
 * plain message. A failure must never look like "you have no chats".
 */
export type LineChatListResult =
  | { ok: true; chats: LineChatOption[] }
  | { ok: false; reason: 'disabled' | 'error'; message: string };

/**
 * A group or friend a LINE PC flow step can send to. `needsOpen`: LINE PC has no key for it yet —
 * it can be picked, but the send fails until the user opens that chat once in LINE PC.
 */
export interface LineSelfTargetOption {
  id: string;
  name: string;
  type: 'group' | 'personal';
  /** ISO time of the chat's last activity; absent for a chat never opened on this PC. */
  lastMessageAt?: string;
  sendable: 'ready' | 'needsOpen';
}

/** The LINE PC recipient picker's list: the user's own id (their one-person group), then the chats. */
export type LineSelfTargetListResult =
  | { ok: true; ownId: string; ownName: string; targets: LineSelfTargetOption[] }
  | { ok: false; reason: 'disabled' | 'error'; message: string };

export interface LineSettingsSnapshot {
  enabled: boolean;
  hasChannelAccessToken: boolean;
  channelAccessTokenPreview: string;
  hasChannelSecret: boolean;
  channelSecretPreview: string;
  port: number;
  pairing: LinePairingSnapshot;
  /** Per-account grants keyed by the LINE user id; no entry means no grants. */
  permissions: Record<string, BotGrant[]>;
  /** What an account is given when it pairs with a code. */
  defaultGrants: BotGrant[];
  webhookPath: string;
  llmDirect: BotLlmDirectConfig;
  runtime: LineRuntimeSnapshot;
}

export interface LineCredentialsUpdate {
  channelAccessToken: string;
  channelSecret: string;
}

/**
 * Bot platforms this computer reaches over a socket it opens itself (Discord's gateway, Slack's
 * Socket Mode), or, for `lineSelf`, through LINE PC on this computer (the user's own account reads
 * and answers): no public address, no webhook. They pair with a code like LINE, keep string ids,
 * and share one settings section, one set of IPC channels and one runtime shape.
 */
export type SocketBotPlatform = 'discord' | 'slack' | 'lineSelf';
export const SOCKET_BOT_PLATFORMS: readonly SocketBotPlatform[] = ['discord', 'slack', 'lineSelf'] as const;

export function isSocketBotPlatform(value: string): value is SocketBotPlatform {
  return (SOCKET_BOT_PLATFORMS as readonly string[]).includes(value);
}

/**
 * The secrets each socket platform signs in with, by config field: Slack needs its app token too;
 * LINE PC needs none (it reads the LINE PC database the LINE reader connector already opens).
 */
export const SOCKET_BOT_SECRET_FIELDS = {
  discord: ['botToken'],
  slack: ['botToken', 'appToken'],
  lineSelf: [],
} as const satisfies Record<SocketBotPlatform, readonly string[]>;

export type SocketBotSecretField = typeof SOCKET_BOT_SECRET_FIELDS[SocketBotPlatform][number];

/** The socket platforms that sign in with a secret — the ones a secret-health scope covers. */
export type SecretSocketBotPlatform = Exclude<SocketBotPlatform, 'lineSelf'>;

export function hasSocketBotSecrets(platform: SocketBotPlatform): platform is SecretSocketBotPlatform {
  return SOCKET_BOT_SECRET_FIELDS[platform].length > 0;
}

export type SocketBotRuntimeStatus = BotRuntimeStatus;

export interface SocketBotAccountInfo {
  /** The bot's own user id. */
  id: string;
  name: string;
  /** Discord: the link that adds the bot to a server. */
  inviteUrl?: string;
  /** Slack: the workspace the app is installed in. */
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
  /** Each secret field: whether it is set, and a masked preview. Never the secret itself. */
  secrets: Partial<Record<SocketBotSecretField, { has: boolean; preview: string }>>;
  pairing: { pendingCodes: PendingPairingCode[]; pairedUsers: LinePairedUser[] };
  /** Per-account grants keyed by the platform's user id; no entry means no grants. */
  permissions: Record<string, BotGrant[]>;
  /** What an account is given when it pairs with a code. */
  defaultGrants: BotGrant[];
  llmDirect: BotLlmDirectConfig;
  runtime: SocketBotRuntimeSnapshot;
}

/** A settings change; a failure carries the snapshot too unless the request named no known platform. */
export type SocketBotActionResult =
  | { ok: true; snapshot: SocketBotSettingsSnapshot }
  | { ok: false; message: string; snapshot?: SocketBotSettingsSnapshot };

/** One mailbox as the renderer may see it: never its password. */
export interface MailAccountView {
  id: string;
  /** The address, which is also the sign-in name for both servers. */
  user: string;
  /** `microsoft` signs in with a Microsoft account; `hasPassword` then means "still signed in". */
  auth: 'password' | 'microsoft';
  host: string;
  port: number;
  hasPassword: boolean;
  imapHost: string;
  imapPort: number;
  /** The IMAP server mail is read from: the typed one or the one the address implies; '' = send only. */
  readHost: string;
}

export interface EmailSettingsSnapshot {
  accounts: MailAccountView[];
  /** The account new mail goes out from; '' when there is none. */
  defaultId: string;
}

export interface DataKeyStatus {
  hasKey: boolean;
  preview: string;
}

export const DATA_KEY_MOENV = 'moenv';

/** The user's own TDX key (Client ID + Secret) for the Taiwan rail connector; optional. */
export const DATA_KEY_TDX_ID = 'tdx.clientId';
export const DATA_KEY_TDX_SECRET = 'tdx.clientSecret';

/**
 * The LINE PC database key. Recovering it is slow, so it is kept between launches, in the data-key
 * store rather than config.json because the backup archive does not collect that store.
 */
export const DATA_KEY_LINE_DB = 'line.dbKey';

/** The Mail card's form for one account: one sign-in for sending (SMTP) and reading (IMAP). */
export interface MailAccountInput {
  /** The account being changed; '' adds a new one. */
  id: string;
  /** The address, which is also the sign-in name for both servers. */
  user: string;
  /** Blank keeps the saved password. */
  password: string;
  host: string;
  port: number;
  /** Blank = the server the address implies, or none (send only). */
  imapHost: string;
  imapPort: number;
}

/** Saving tests the account first; a failure names the server and a translated reason. */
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
  /**
   * A bot's picture or file sent to a stand-in model because the bot's own takes no uploads: a
   * failure is answered with one fixed line, its cause only logged.
   */
  uploadFallback?: boolean;
  requesterName?: string;
  conversationPath?: string;
  placeholderTitle?: string;
  sendId?: string;
  sessionKey?: string;
  /** Name prefix when the reply starts a new file (a bot chat's conversation). */
  fileLabel?: string;
  /** The prompt carries fetched outside content (a page or a transcript), not only what the user typed. */
  external?: boolean;
  /** The Maps place whose reviews this prompt carries; the conversation remembers it for replayed follow-ups. */
  mapPlace?: MapPlaceRef;
  /** A bare Maps link's place photos (addresses without a size suffix), fetched while the model answers and shown with it. */
  placePhotos?: string[];
  /** Clipboard digest taken right after a hotkey capture; the answer goes back on the clipboard only while it still matches. */
  clipboardFingerprint?: string;
  /** The app picked the provider for what only it can do (Gemini watching a video link): never switched to another. */
  providerPinned?: true;
  /** A chat `!` command whose output this prompt carries: recorded on the turn, kept without an answer. */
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
  /** An error after which the turn was still written (a `!` command's): the file has changed. */
  kept?: true;
  /** The user pressed Stop: nothing to report, and the composer may take the question back. */
  stopped?: true;
}

/** Where a chat `!` command would run now. */
export interface ShellInfo {
  shell: string;
  folder: string;
}

export interface ShellRunRequest {
  command: string;
  /** The model that reads the result. */
  targetUrl: string;
  sendId: string;
  conversationPath?: string;
}

export type ShellRunReply = { ok: true } | { ok: false; error: string };

/** A running `!` command's latest lines; `done` once it has ended (the model's answer follows as a chat turn). */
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

/**
 * How opaque the card under the text is, in percent; lower lets the background show through.
 * The floor is where the body text of the most saturated palette (nebula) still reads at 4.5:1 —
 * coloured text falls back on its own (captureCardCssVars), body text has nothing to fall back to.
 */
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

/**
 * The ceiling for any raster capture, in encoded pixels (logical height x pixel ratio). WebP caps
 * each dimension at 16383; past Chromium's max texture size a PNG silently repeats the document from
 * the top, so producing bytes is not proof a capture succeeded.
 */
export const MAX_CAPTURE_ENCODED_HEIGHT = 16_383;

/**
 * Extra page height a PDF export needs beyond the measured layout: printToPDF lays the document out
 * again and comes out slightly taller, by an amount that grows with line boxes (tables, code), not a
 * fixed ratio. 1% + 8px leaves headroom; the excess is absorbed inside the card so the margin stays even.
 */
export function printPageSlack(logicalHeight: number): number {
  return Math.ceil(Math.max(0, logicalHeight) * 0.01) + 8;
}

export interface CaptureHeightVerdict {
  ok: boolean;
  /** What the encoder actually sees: the logical height multiplied by the pixel ratio. */
  encodedHeight: number;
  limit: number;
  /** A wider capture that should fit, or null when even the widest one will not. */
  suggestedWidth: number | null;
}

/** The encoder sees `logicalHeight * pixelRatio`, so the limit is checked against that, not the logical height. */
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

/**
 * Reflowed text shortens roughly in proportion to how much wider it gets, so the width
 * that fits is about `width * encodedHeight / limit`, taken with headroom. The estimate
 * only has to be good enough to suggest: being wrong costs another in-panel notice.
 */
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
  /** Percent, MIN_CARD_OPACITY–100. */
  cardOpacity: number;
  pixelRatio: number;
  zip: boolean;
}

export type QuickExportFormat = CaptureFormat | 'text';

export interface QuickExportSettings {
  /** Empty = the quick-export hotkey is off; the per-reply buttons in chat work either way. */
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

/**
 * Box a screen region and ask about it. J is the next key along the home row from the other two
 * (G, H), under the same modifiers; it stays clear of the systems' own screenshot keys
 * (Win+Shift+S, Cmd+Shift+3/4/5) and of macOS's own Cmd+Ctrl combos (F, Q, D, Space).
 */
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
  /** Why the previous attempt failed, shown above the controls when the panel reopens. */
  notice?: string;
  format: QuickExportFormat;
  zip: boolean;
  width: number;
  margin: number;
  cardOpacity: number;
  palette: string;
  backgroundStyle: CaptureBackgroundStyle;
  direction: string;
  /** Settings' resolution: the panel multiplies the card's measured height by it. */
  pixelRatio: number;
  theme: Theme;
  /** The card the preview draws; null draws the schematic only. */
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
    /** Unfilled templates: the panel fills them with its own measurement. */
    tooTall: CaptureTooTallTemplates;
    share: ExportPromptShareStrings;
  };
  sizes: Array<{ value: number; label: string }>;
  backgroundStyles: Array<{ value: CaptureBackgroundStyle; label: string }>;
  /** The models that can suggest a file name; null when this panel offers no naming. */
  naming: ExportNaming | null;
  share: ExportPromptShareState;
}

/** The card text the quick-export preview draws, with what main fills in for the capture window. */
export interface ExportPromptPreview {
  payload: MarkdownCapturePayload;
  markdownLabels?: MarkdownLabels;
  readingFont?: 'default' | 'serif';
}

/** `{{format}}`, `{{limit}}`, `{{height}}` and `{{width}}` left in, for whoever measured the card. */
export interface CaptureTooTallTemplates {
  over: string;
  switch: string;
  widen: string;
}

/**
 * Only ever suggest what the quick-export panel can change: the width picker, or PDF. Shared by
 * the panel (warned before export, from its preview) and main (after a capture came back too tall).
 */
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
  // CJK sentences already close with a full-width stop, which supplies its own spacing.
  return over + (/[。！？]$/.test(over) ? '' : ' ') + hint;
}

/** One model the panel can ask for a file name. */
export interface ExportNameModel {
  url: string;
  label: string;
  /** A key's preset, for its brand icon; absent on a web provider and on a key group. */
  byokType?: ByokProviderType;
}

export interface ExportNaming {
  /** Web providers first, then keys, then key groups; `label` null on the first. */
  sections: Array<{ label: string | null; models: ExportNameModel[] }>;
  /** The quick-action model (shared with rewriting and translation), ticked in the menu. */
  modelUrl: string;
}

/** The panel asking main for a file name; `id` pairs the answer with the request. */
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
  /** Percent, MIN_CARD_OPACITY–100; absent = DEFAULT_CARD_OPACITY. */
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
  /** Filled in by main: the capture window has no language loaded. */
  markdownLabels?: MarkdownLabels;
  /**
   * The reading face the card uses, filled in by main from the reading preferences. Only serif
   * carries over (code alone is monospace on a card); the in-app preview falls back to the app's own.
   */
  readingFont?: 'default' | 'serif';
}

export interface MarkdownCaptureResult {
  ok: boolean;
  filePath?: string;
  error?: string;
  canceled?: boolean;
}

/** A conversation saved as plain Markdown (no hidden markers) where the user picked. */
export type MarkdownExportResult = MarkdownCaptureResult;

/** Several conversations at once: one file each, into a folder the user picks. */
export type BatchCaptureFormat = 'pdf' | 'png';

export interface BatchCaptureItem {
  /** What the user calls it — shown when this one fails. */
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
  /** `tooTall`: past the raster ceiling, so only PDF can hold it. */
  reason: 'tooTall' | 'error';
  detail?: string;
}

export interface BatchCaptureResult {
  /** `busy`: another batch is still running; `canceled`: the folder picker was dismissed. */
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

export type SkillType = 'shell' | 'run' | 'js' | 'browser' | 'browser_open' | 'browser_js' | 'browser_close' | 'llm' | 'clipboard' | 'delay' | 'notify' | 'capture' | 'share' | 'bot' | 'rss' | 'stop' | 'comment' | 'scraper' | 'search' | 'research' | 'gmap_reviews' | 'line_read' | 'telegram_read' | 'mcp' | 'loop' | 'end_loop' | 'if' | 'end_if' | 'on_change' | 'sysinfo' | 'http' | 'youtube' | 'youtube_subs' | 'youtube_info' | 'youtube_download' | 'sticker_store' | 'x_posts' | 'x_thread' | 'x_trends' | 'x_media' | 'ptt_board' | 'power' | 'restart_app' | 'file_write' | 'file_read' | 'file_list' | 'file_delete' | 'file_download' | 'email_send' | 'text' | 'translate' | 'stock' | 'forex' | 'weather' | 'air_quality' | 'calendar' | 'mail_fetch' | 'almanac' | 'tw_invoice' | 'app_store' | 'price_search' | 'random' | 'break' | 'continue';

export interface SkillInstance {
  id: string;
  type: SkillType;
  label: string;
  config: Record<string, string>;
  outputKey: string;
  /** A saved visual annotation; not part of the step's execution settings. */
  color?: FlowStepColor;
}

export const TRIGGER_TYPES = ['hotkey', 'cron', 'manual', 'bot', 'chat', 'system', 'file', 'message'] as const;
export type TriggerType = typeof TRIGGER_TYPES[number];

/**
 * Where a message trigger hears messages: LINE on this computer (read through the LINE connector)
 * or the Telegram groups the user's bot is in.
 */
export type MessageSourcePlatform = 'lineSelf' | 'telegram';
export const MESSAGE_SOURCE_PLATFORMS: readonly MessageSourcePlatform[] = ['lineSelf', 'telegram'] as const;

/**
 * What a system trigger waits for. `signin` is the user getting into the computer either way: a
 * fresh sign-in (which starts Yobi through "Launch at startup") or unlocking the screen.
 */
export const SYSTEM_EVENTS = ['signin', 'startup', 'resume', 'unlock', 'lock'] as const;
export type SystemEvent = typeof SYSTEM_EVENTS[number];
/** What actually happens: Yobi started, the computer woke, or the screen was unlocked or locked. */
export type SystemOccurrence = Exclude<SystemEvent, 'signin'>;

export type BotPlatform = 'telegram' | 'line' | SocketBotPlatform;
export const BOT_PLATFORMS: readonly BotPlatform[] = ['telegram', 'line', ...SOCKET_BOT_PLATFORMS] as const;
/** Each platform's own name, as people know it: the same in every language. */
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

/**
 * A platform typed or stored by hand (a step's `platform`, a run's trigger platform), in any case:
 * `lineSelf` is camelCase, so lower-casing the input before `isBotPlatform` would never find it.
 */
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
  /** interval + hours: fire at this minute past the hour. */
  intervalMinuteOffset?: number;
  /** monthly: days 1-31, plus LAST_DAY_OF_MONTH (-1) for the month's final day. */
  monthDays?: number[];
  /** yearly: 1-12. */
  scheduleMonth?: number;
  /** yearly: 1-31. */
  scheduleDay?: number;
  /** once: 'YYYY-MM-DD'. */
  onceDate?: string;
  /** Run once on next launch when the machine was off at the scheduled time. */
  catchUpMissed?: boolean;
  /** once: delete the flow after the schedule's run succeeds (see `shouldDeleteAfterRun`). */
  deleteAfterRun?: boolean;
  botCommand?: string;
  botCommandDescription?: string;
  botInputVariable?: string;
  /**
   * Who may run this bot command: 'all' = every paired account, 'users' = only botAllowedUserIds
   * (an empty list is nobody), 'admins' = the owner and admin-grant holders in a private chat.
   * Absent on flows saved before the field existed, which keep the legacy reading of the list:
   * non-empty = only those ids, empty = every paired account (the admins when the flow reads the
   * owner's own data; `shared/botCommandAccess.ts`).
   */
  botAccess?: 'all' | 'users' | 'admins';
  /** Bot user ids allowed to run this command; see botAccess for what an empty list means. */
  botAllowedUserIds?: string[];
  chatCommand?: string;
  chatCommandDescription?: string;
  chatInputVariable?: string;
  /** system: which event starts the flow. */
  systemEvent?: SystemEvent;
  /** file: the folder watched for new files (absolute, or under the home folder with "~"). */
  watchFolder?: string;
  /** file: name patterns such as "*.pdf; *.png"; blank = any file. */
  watchPattern?: string;
  /** file: also watch the folders inside it. */
  watchSubfolders?: boolean;
  /** message: the app whose chats are heard. */
  messagePlatform?: MessageSourcePlatform;
  /** message: the chats heard, by id (picked in the editor) or by name (written by hand or by the AI build). */
  messageChats?: string[];
  /** message: only messages holding one of these words (comma separated); blank = every message. */
  messageKeyword?: string;
}

export interface SchedulePreview {
  /** ISO timestamps of the next fire times, straight from the scheduler that will run them. */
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
  /** `chat` only: the variable whose value ("telegram" | "line") decides which bot's chats the picker lists. */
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
  /**
   * Built or last changed from a bot chat by an admin who is not the owner: every run reads the
   * public web only, as a bot message does — never this computer or its local network. Saving the
   * flow in the desktop editor lifts it.
   */
  publicWebOnly?: boolean;
}

export const FLOW_EXPORT_TYPE = 'flow-export';
export const LEGACY_FLOW_EXPORT_TYPE = 'agentflow-export';

export type FlowStepStatus = 'pending' | 'running' | 'completed' | 'error' | 'skipped';

/**
 * Why a step was skipped on purpose: a stop step, break/continue, or the user pressing Stop.
 * A code, not prose — the run panel words it in the app language, and none of these is a failure.
 * A stop step ends the run only at the top level; inside a loop it skips the item (`stoppedItem`).
 */
export type FlowStepNote = 'stopped' | 'stoppedItem' | 'aborted' | 'break' | 'continue' | 'notInLoop';

export interface FlowExecutionLog {
  flowId: string;
  stepId: string;
  stepIndex: number;
  status: FlowStepStatus;
  output?: string;
  /** What went wrong. Only real failures carry one; an intentional skip carries `note` instead. */
  error?: string;
  /**
   * `error` in the user's language — what the run panel shows. `error` itself stays the engine's
   * English diagnostic, which the copy button and the run export keep.
   */
  displayError?: string;
  note?: FlowStepNote;
  timestamp: string;
}

export interface FlowExecutionResult {
  /** Plain text for the asking chat only, separate from step outputs and replay. */
  displayText?: string;
  flowId: string;
  success: boolean;
  outputs: Record<string, string>;
  /** The engine's English diagnostic: the log, the metrics and the run export read this one. */
  error?: string;
  /**
   * The failure as a person reads it — in the user's language and naming the step that failed.
   * Notifications, bot replies and the chat toast show this, falling back to `error`.
   */
  displayError?: string;
  completedSteps: number;
  totalSteps: number;
  completedAt: string;
  aborted?: boolean;
  tokenUsage?: TokenUsage;
  finalOutput?: string;
  lastLlmProvider?: string;
  titleHint?: string;
  /**
   * Steps that failed but were swallowed by `emitFailFlag`. The run still reports `success`,
   * so this is the only place the loss is visible to the caller.
   */
  softFailures?: number;
  /** The first of those failures as a person reads it, like `displayError`. */
  softFailureError?: string;
  /**
   * Buttons of the last bot step that had any. When the run came from the chat (no bot to send
   * to), the chat draws them under the answer; pressing one sends the command again with `input`.
   */
  buttons?: FlowButton[];
  /** Files the run saved on this computer (a downloaded video); the chat offers their folder. */
  savedFiles?: string[];
  /**
   * Photos and videos the desktop chat shows under the answer without their being kept (a pasted
   * X post's media, a video's cover): they live in the chat's media cache, not a chosen folder.
   */
  chatMedia?: string[];
  /**
   * A forwarded forum article's header (a PTT article) as the step that answered wrote it: the
   * desktop chat draws it as a card in place of the answer's opening block (`TurnPostCard` JSON).
   */
  postCard?: string;
}

export interface FlowButton {
  label: string;
  input: string;
  /**
   * A picture of what the button takes (one of a person's stories): a file in the chat's media
   * cache for the desktop chat, an https URL for LINE. Rides beside `buttons` in a step's
   * `buttonImages` (`formatButtonImages`); never part of the `label | input` text.
   */
  image?: string;
  /**
   * An https address the button opens instead of running the flow again (a Telegram sticker set
   * already made: its "add" link). Rides beside `buttons` in a step's `buttonLinks`
   * (`formatButtonLinks`); only a Telegram bot step reads it, anywhere else the button runs its input.
   */
  url?: string;
  /**
   * Begins a new group of buttons: a blank line before it in `buttons`. A bot chat lays each
   * group out on rows of its own (`flowButtonRows`); the desktop chat ignores it.
   */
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

/** `deep`: several sub-questions researched one by one, checked for gaps, then written up together. */
export type SearchMode = 'standard' | 'quick' | 'deep';

export interface SearchCommandResult {
  success: boolean;
  error?: string;
  filePath?: string;
}

export const BUILTIN_AGENT_COMMAND = 'agent';
export const BUILTIN_AGENT_FLOW_ID = '__builtin:agent__';

export const AGENT_ASK_TOOL = 'ask_user';

export interface AgentCommandResult {
  success: boolean;
  error?: string;
  filePath?: string;
  question?: string;
  /** Answers the question offers, in the order shown; the chosen text is sent back as the answer. */
  choices?: string[];
  runId?: string;
  /**
   * The connectors the run itself holds, reported with a question. A run resumed from the banner has
   * no composer scope to record, and the reply typed under its connector still has to match one.
   */
  mcpServerIds?: string[];
  /**
   * The run went online (a web tool, or a pasted link fetched). The composer turns its "web" switch
   * on to match, with the same undo notice an explicit search request gets, so the user can turn it back off.
   */
  usedWeb?: boolean;
}

/**
 * One change the agent proposed and what became of it — the persisted, renderer-safe view of the
 * main process's action record. Read by the next turn in the conversation and by the trace view.
 */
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

/** One call a delegated helper made, as the row of its `delegate` step shows it. */
export interface AgentHelperStep {
  tool: string;
  /** What it worked on, from the fields a step may show (`stepParam`). */
  param?: string;
  /** The helper's own title for the call. */
  doing?: string;
  /**
   * How the call ended; absent while it runs. A live trace sends each step twice: when it starts
   * (no status) and when it ends (with one), the second standing for the first.
   */
  status?: 'ok' | 'error';
}

export interface AgentTurnRecord {
  /** The step: one per call, the number the model and the trace rows use. */
  index: number;
  /**
   * The model decision that produced this step. A `call_tools` batch files several steps under one
   * turn, and a resumed run continues the TURN count from here. Absent on records written before
   * batches existed, where a turn was always exactly one step and `index` is it.
   */
  turn?: number;
  thought: string;
  /** The model's own title for this step (`readDoing`); absent when it wrote none or an unusable one. */
  doing?: string;
  /** A `delegate` step: what its helper did, in order. */
  helperSteps?: AgentHelperStep[];
  tool: string;
  config: Record<string, string>;
  observation: string;
  status: 'ok' | 'error';
  /** When the call started (ISO). Absent on records written before timings were kept. */
  at?: string;
  /**
   * How long the model took to decide on this turn, repairs included. Only on the first step of a
   * turn — the other calls of a batch came out of the same decision.
   */
  modelMs?: number;
  /** How long the tool itself ran. */
  toolMs?: number;
  /** A research call's checklist as it ended: what was read, what failed, how many sources. */
  research?: ResearchProgress;
}

export type AgentRunStatus = 'running' | 'failed' | 'cancelled' | 'done' | 'awaiting';

/**
 * Whether a delivered answer achieved the whole goal. `unfinished`: the model itself said part of the
 * goal is still undone. `limit`: the run stopped on its step, time or token budget (or stopped
 * producing usable steps) before the model said it was done. Absent on runs written before this.
 */
export type AgentCompletion =
  | { status: 'complete' }
  | { status: 'partial'; reason: 'unfinished' | 'limit'; missing?: string };

/**
 * The chat message a bot request replies to ("@bot analyse this" under someone's message). Kept
 * apart from the goal: the goal stays the requester's own words, and this is someone else's text.
 */
export interface AgentReplyContext {
  /** Who wrote it, as the chat shows them; '' when the chat does not say. */
  from: string;
  /** Its text, or the part the requester quoted; '' for a message with only a picture or a file. */
  text: string;
  /** The bot's own earlier message. */
  self?: boolean;
  /**
   * Nobody but the person asking chose its words: their own message, or the bot's answer in their
   * private chat. Without it the run carries someone else's text (`botPermissions/othersText.ts`).
   */
  asker?: true;
  /** What else it carries that the model is not shown (`photo`, `video`, `sticker`…). */
  media?: string;
}

/** One message of the group talk around a bot request, oldest first. */
export interface AgentChatLine {
  from: string;
  text: string;
  /** When it was said, "MM-DD HH:MM" on this computer's clock. */
  at?: string;
  /** Written by the person asking. */
  asker?: true;
  /** The message the request replies to. */
  replied?: true;
}

/** A page read for a bot run before it started: its text, or why there is none. */
export interface AgentLinkedPage {
  url: string;
  title: string;
  text: string;
  truncated: boolean;
  failure?: string;
  /** The Internet Archive's copy, the site no longer having the page: the day it was taken and where to open it. */
  archived?: { day: string; url: string };
}

/** A page a bot forwards as it stands: the Markdown of each part, and the site's own media for it. */
export interface BotPageForward {
  link: string;
  images: string[];
  /** The title and where it comes from. */
  opening: string;
  body: string;
  /** How many replies there are, and the link. */
  closing: string;
}

export interface AgentRunState {
  /** Words awaiting delivery across a clarification, separate from model-visible turns and evidence. */
  pendingLyrics?: string[];
  runId: string;
  goal: string;
  providerUrl: string;
  conversationPath?: string;
  /** The id in that conversation's thread marker: finds the file again after it was moved. */
  conversationId?: string;
  attachments?: string[];
  /** Persisted, so the answer to a question this run asks is still about the same message. */
  replyTo?: AgentReplyContext;
  /** The group talk around the request (`GroupChatLog.contextFor`), persisted for the same reason. */
  recentChat?: AgentChatLine[];
  /**
   * The request is about the group's talk itself ("sum up the chat above"): answered from
   * `recentChat` alone, never from the bot's own earlier exchanges with this person.
   */
  chatRecap?: true;
  /** The page the request is about, persisted so an answered question does not read it again. */
  linkedPage?: AgentLinkedPage;
  /**
   * Bot runs: connectors the request names that the asker may not use in this chat, by display
   * name (`withheldBotConnectors`). The prompt says so, so the model neither hunts for another way
   * in nor blames a missing command.
   */
  withheldConnectors?: string[];
  /**
   * Working copies of the attached Office files in the output folder (`officeWorkingCopies`), by
   * the names the agent's tools read; made once, so a resume edits the same copies.
   */
  workingCopies?: string[];
  /**
   * The MCP servers the user disclosed for this run. Persisted, so a resume discloses the same
   * set. Read through `readRunConnectors` — a resume that silently loses its scope widens what
   * the agent may touch.
   */
  mcpServerIds?: readonly string[];
  /** The knowledge bases the user attached for this run (searched first). Persisted for a resume. */
  knowledgeIds?: readonly string[];
  /**
   * The user asked only those bases ("knowledge base only"): the run's one tool is `kb_search` over
   * them. Persisted, so answering its question never widens the run to the full kit.
   */
  knowledgeOnly?: true;
  /**
   * Within a knowledge-only run, the documents the user limited it to, by base id
   * (`KnowledgeFileScope`). Persisted: a resume never widens it, and a document deleted since is
   * simply not found.
   */
  knowledgeFiles?: Readonly<Record<string, readonly string[]>>;
  /** The slash command that started the run, for the conversation badge. */
  mcpCommandName?: string;
  /**
   * The "web" capability this run was started with. `undefined` means on — the default, and what
   * every run written before the toggle existed had. A resume must keep it: re-enabling the web
   * on resume would widen a run the user deliberately narrowed.
   */
  web?: boolean;
  /**
   * Set on every run a Telegram/LINE message starts: `agent` when the account holds the agent grant
   * (the full bot kit), `chat` otherwise (the narrow chat scope). A resume re-applies it and narrows
   * it to `chat` if the grant is gone; a bot run without it resumes on the narrow scope — answering a
   * question must never widen what the run may touch.
   */
  botScope?: 'chat' | 'agent';
  /**
   * `none`: the program decided this run reaches no MCP connector at all — a bot requester who is
   * not the user's own account in a private chat. Unlike an empty `mcpServerIds` (which means "not
   * scoped"), this survives a save and a resume, so a later turn cannot widen it.
   */
  connectors?: 'none';
  /**
   * Set on every Telegram/LINE run: what the requesting account's grants allowed when the run
   * started — the web tools, this computer's files and devices, and which connectors (`all`, none,
   * or the listed server ids). A resume re-reads the grants and keeps only what both allow, so
   * revoking a grant while a question is pending narrows the run and a new grant never widens it.
   * `shell` and `manage` (the Yobi connector) are absent on runs saved before those grants existed,
   * which reads as not granted.
   */
  botGrants?: { web: boolean; local: boolean; shell?: boolean; manage?: boolean; connectors: 'all' | 'none' | string[]; knowledge?: 'all' | 'none' | string[] };
  status: AgentRunStatus;
  /**
   * The step ceiling this run negotiated for itself. Absent on runs written before the ceiling
   * was self-assessed, and on runs that never raised it — a resume falls back to the default,
   * which is what those runs had anyway.
   */
  maxTurns?: number;
  /** What the first action said the GOAL lets this run change. Kept so a resume starts from it. */
  intent?: { change: string[]; content: string };
  /** The append-only checklist and completed item numbers, preserved across resumes. */
  plan?: { steps: string[]; done: number[] };
  /**
   * The facts this run read and every change it proposed, with what became of each. A later turn in
   * the same conversation loads these instead of trusting the answer text written about them.
   */
  evidence?: { facts: unknown[]; actions: AgentActionSummary[] };
  /**
   * Pictures `draw_image` kept in the chat media folder, in the order drawn. They go out with the
   * run's answer, so one drawn before a question still reaches the user after the answer to it.
   */
  pictures?: string[];
  /**
   * Files `export_file` rendered in the chat media folder (a PDF or a picture of an answer), sent
   * with the run's answer as files rather than photos.
   */
  documents?: string[];
  /**
   * The flows this run saved or changed, oldest first. A later "change it" in the same
   * conversation means the last of them; absent on runs written before flows could be edited.
   */
  flows?: { id: string; name: string }[];
  /**
   * A flow an admin's bot run built or changed and is waiting for them to approve in the chat. Kept
   * here, not on the question: the question's config goes back into the model's prompt, and this
   * flow holds the paired chat ids its bot steps send to. Cleared once the answer is handled.
   */
  pendingFlow?: AgentPendingFlow;
  turns: AgentTurnRecord[];
  result?: { title: string; content: string; completion?: AgentCompletion };
  /** What the user was told, in their language. */
  error?: string;
  /**
   * The engine's English behind `error`, when it says something `error` does not — the copied
   * trace is a bug report, and "could not produce a result" alone does not say why.
   */
  errorDetail?: string;
  /**
   * A failure of this run is already on the stats page. Resuming a failed run continues the same
   * run, so whatever the resume ends in is not counted a second time.
   */
  metricCounted?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AgentRunSummary {
  runId: string;
  goal: string;
  providerUrl: string;
  /** The conversation the run was started in; "Continue" reopens it. */
  conversationPath?: string;
  status: AgentRunStatus;
  turns: number;
  updatedAt: string;
}

export type AgentStageLabel =
  /** Flow building's own phases (research reports its checklist as a `research` event instead). */
  | 'planning' | 'analyzing' | 'repairing'
  /** The provider answered with its previous reply word for word; the turn is asked again in a new chat. */
  | 'repeated'
  | 'confirming' | 'verifying'
  /** The model finished while saying the goal is not done, and was sent back to finish the work. */
  | 'held'
  /** Flow building: matching the request against the skill list, and writing the steps. */
  | 'discovering' | 'building'
  /** `kb_search`: reading the knowledge base's new and changed files first ("12/40"). */
  | 'indexing';

export type AgentTraceEvent =
  /** A desktop run left the queue and is past the link shortcut: its clock starts at `at`. */
  | { kind: 'started'; at: number }
  | { kind: 'thinking'; turn: number; provider?: string }
  | { kind: 'tool'; turn: number; tool: string; config: Record<string, string>; thought?: string; doing?: string }
  | { kind: 'plan'; steps: string[]; done: number[] }
  | { kind: 'stage'; turn: number; label: AgentStageLabel; detail?: string }
  /** The user answered the confirmation on step `turn`: the step no longer waits on them. */
  | { kind: 'answered'; turn: number }
  /** The helper of the `delegate` step `turn` made a call, or one ended (`step.status` set: it stands for the call it settles). */
  /**
   * `helperStep` (forwarded from a helper only): the helper's own step the call or checklist is,
   * so the row knows whether the research that owns its checklist is still running.
   */
  | { kind: 'helper'; turn: number; step: AgentHelperStep; helperStep?: number }
  | { kind: 'research'; turn: number; progress: ResearchProgress; helperStep?: number }
  | { kind: 'observation'; turn: number; tool: string; status: 'ok' | 'error'; preview: string }
  | { kind: 'synthesizing' }
  | { kind: 'done'; title: string }
  | { kind: 'question'; question: string; choices?: string[] }
  | { kind: 'failed'; error: string }
  | { kind: 'cancelled' };

export interface AgentTracePayload {
  runId: string;
  event: AgentTraceEvent;
}

/**
 * Why a build phase stopped, when the raw `error` is not something to show a person: the model
 * answered every attempt, but never with output the validator accepted. `error` is then the last
 * rejection, written for the model's repair prompt.
 */
export type FlowBuildFailureReason = 'invalid_output';

export type FlowGenerationResult =
  | { ok: true; flow: FlowDefinition }
  | { ok: false; error: string; reason?: FlowBuildFailureReason };

export interface FlowAssessment {
  skills: string[];
  trigger: TriggerType;
  outline: string[];
  gaps: string[];
  /**
   * What the assessor could not work out from the request, and would otherwise have invented a
   * value for — a missing feed URL, recipient or report source. Empty when the request is
   * concrete enough to build from, which is the common case and the one that must stay fast.
   */
  questions: string[];
  verdict: 'full' | 'partial' | 'none';
}

export type FlowAssessResult =
  | { ok: true; assessment: FlowAssessment }
  | { ok: false; error: string; reason?: FlowBuildFailureReason };

/** The five phases of building a flow, in the order they run. */
export const FLOW_BUILD_PHASES = ['understand', 'discover', 'plan', 'build', 'verify'] as const;

export type FlowBuildPhase = typeof FLOW_BUILD_PHASES[number];

/** An integration a step needs before it can do anything, and that the user has to set up once. */
export type FlowSetupNeed = 'bot' | 'email' | 'line' | 'ytdl' | 'calendar' | 'mailbox' | 'telegram';

export interface FlowBuildBlocker {
  skill: SkillType;
  need: FlowSetupNeed;
}

export type FlowBuildIssueKind =
  /** A required config field the generator left blank or filled with a placeholder. */
  | 'blank'
  /** An in-loop step that would strand the whole batch when one item fails. */
  | 'failsoft'
  /** A step whose integration is not set up yet. */
  | 'setup'
  /** A bot step naming a recipient that matched no paired chat, or more than one. */
  | 'recipient'
  /** A bot step that, left blank, sends to every one of several paired people. */
  | 'broadcast'
  /** A LINE PC bot step with more recipients than one step may send to (`LINE_SELF_MAX_RECIPIENTS`). */
  | 'tooManyRecipients';

export interface FlowBuildIssue {
  kind: FlowBuildIssueKind;
  /** 1-based, matching how steps are numbered everywhere else the user sees them. */
  step: number;
  skill: SkillType;
  /** The config key at fault for 'blank'; the integration for 'setup'; the name for 'recipient'; the head count for 'broadcast'. */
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
  /** The model the request actually went to — not always the one the user picked. */
  | { kind: 'provider'; label: string }
  /** What the request resolved to, and what of it is not set up yet. */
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

/** One question the build asked, paired with what the user answered. */
export interface FlowClarification {
  question: string;
  answer: string;
}

/** One build attempt; `answers` is present only on a retry that carries the user's replies. */
export interface FlowBuildRequestPayload {
  description: string;
  buildId: string;
  answers?: FlowClarification[];
  /** The model the user picked for this build; empty uses the default flow-build model. */
  providerUrl?: string;
}

export type FlowBuildOutcome =
  | { status: 'created'; flow: FlowDefinition; report: FlowBuildReport }
  | { status: 'questions'; questions: string[] }
  | {
    status: 'failed'; phase: FlowBuildPhase; error: string; reason?: FlowBuildFailureReason;
    blocked?: FlowBuildBlocker[];
  };

/** A step named in a flow-change confirmation: the user's label, and the skill for the badge. */
export interface AgentFlowStepRef {
  label: string;
  type: string;
}

/**
 * Why a flow approved from a bot chat is still saved switched off: it acts on the computer, the
 * person asking is not the owner and it reads the owner's data or acts as the owner, or it has
 * something left to fill in.
 */
export type AgentPendingFlowHold = 'sensitive' | 'ownerData' | 'ownerActs' | 'issues';

/** A flow built or changed by a bot run, exactly as it will be saved once the chat answer approves it. */
export interface AgentPendingFlow {
  mode: 'build' | 'edit';
  flow: FlowDefinition;
  issues: FlowBuildIssue[];
  /** Absent: a new flow is switched on once saved. An edit keeps the saved flow's state unless `paused`. */
  off?: AgentPendingFlowHold;
  /** An edit: the saved flow's `updatedAt` the change was made against; a newer save voids the approval. */
  baseUpdatedAt?: string;
  /** An edit: what it adds, removes and changes. */
  diff?: Pick<AgentFlowEditSummary, 'added' | 'removed' | 'changed' | 'renamedFrom' | 'trigger'>;
  /** An edit to an enabled flow that is saved switched off (`off` says why). */
  paused?: boolean;
}

/** What an agent's change to a saved flow does, for the confirmation that precedes saving over it. */
export interface AgentFlowEditSummary {
  added: AgentFlowStepRef[];
  removed: AgentFlowStepRef[];
  changed: AgentFlowStepRef[];
  renamedFrom?: string;
  trigger: boolean;
  /** Whether the flow is switched on — a change to an enabled flow runs on its next trigger. */
  enabled: boolean;
  /** It was on, and is saved switched off because the change adds a step that acts on the computer. */
  paused?: boolean;
}

/** Who a flow's bot steps send to, as the confirmation shows it: a chat's name, everyone paired, or the sender of a command. */
export interface AgentFlowRecipient {
  kind: 'name' | 'everyone' | 'sender';
  name?: string;
}

export type AgentConfirmRequestData =
  | {
    kind: 'flow'; flowName: string; stepTypes: string[]; sensitiveTypes: string[];
    edit?: AgentFlowEditSummary;
    /** Absent when no bot step is involved. */
    recipients?: AgentFlowRecipient[];
    /** A one-time flow's moment, local `YYYY-MM-DDTHH:mm`: approving saves it switched on. */
    runAt?: string;
  }
  | {
    kind: 'mcp';
    serverName: string;
    toolName: string;
    argsPreview: string;
    /** The model's plain sentence saying what will change; the dialog shows it above everything else. */
    summary?: string;
    /** Resolved facts the user can judge (which account, which message, who receives it). */
    rows?: AgentConfirmRow[];
    /** False for sending, deleting and built-in connectors, where "always allow" cannot apply. */
    allowAlways?: boolean;
    danger?: boolean;
  }
  | {
    kind: 'shell';
    /** Always shown whole: what is shown is what runs. */
    command: string;
    interpreter: string;
    cwd: string;
    /** The model's title for this step, in the user's language; shown above what the program read. */
    summary?: string;
    /**
     * What the program read: program, action, files of a plain command, and the installed skill whose
     * folder it gets as SKILL_DIR (`agent.shell.confirm.row.*`).
     */
    rows?: AgentConfirmRow[];
    /** Present when "always allow" can cover the command: the programs and actions it would cover. */
    alwaysFor?: string[];
    /** The action that keeps "always allow" off a command the check could otherwise vouch for (`rm`, `send`). */
    oneTimeAction?: string;
  };

export interface AgentConfirmRow {
  key: string;
  value: string;
  /** Localized value instead of `value`, with `vars` interpolated. */
  valueKey?: string;
  vars?: Record<string, string>;
}

/**
 * `runId` is the `/agent` run asking, so the chat can put the request inside that run's turn and
 * mark its conversation in the sidebar; without one (or with no turn of it on screen) the renderer
 * falls back to the modal.
 */
export type AgentConfirmPayload = AgentConfirmRequestData & { id: string; runId?: string };

/**
 * `approveAlways` means different things per kind and deliberately so: for `mcp` it lets that
 * server's edits through; for `shell` it records only the programs and actions of that one command
 * (`alwaysFor`), never "any command". Never widen the shell one into an allow-all — the run that
 * earned it reads untrusted pages into the prompt that writes its next command.
 */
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
  /** Empty follows the bot's default, or the current desktop model. */
  mapsTargetUrl: string;
  articleTargetUrl: string;
  /** Empty uses the built-in Google Maps report. */
  mapsPrompt: string;
  /** A bare Maps place link gets the place's photos first, then the report. */
  mapsPhotos: boolean;
  /** How many of them, 1 to `MAPS_PHOTO_COUNT_MAX`. */
  mapsPhotoCount: number;
  /** The original uploads; otherwise a copy whose longer side is `MAPS_PHOTO_STANDARD_SIDE`. */
  mapsPhotosHd: boolean;
  /**
   * The model that looks at a LINE or Kakao pack and names each sticker's emoji for Telegram.
   * Empty follows the bot's default, or the current desktop model, as the other two do.
   */
  stickerEmojiTargetUrl: string;
}

/** The analysis models in `LinkAnalysisPreferences`, each a model URL; empty follows the caller. */
export const ANALYSIS_TARGET_FIELDS = ['mapsTargetUrl', 'articleTargetUrl', 'stickerEmojiTargetUrl'] as const;

/** Telegram's album limit, and as many as a chat turn shows of one place. */
export const MAPS_PHOTO_COUNT_MAX = 10;
/** The longer side, in pixels, of a place photo when high quality is off. */
export const MAPS_PHOTO_STANDARD_SIDE = 1_600;

export const DEFAULT_LINK_ANALYSIS: LinkAnalysisPreferences = {
  mapsTargetUrl: '', articleTargetUrl: '', stickerEmojiTargetUrl: '', mapsPrompt: '',
  mapsPhotos: true, mapsPhotoCount: MAPS_PHOTO_COUNT_MAX, mapsPhotosHd: false,
};

/** A photo count the setting allows; anything else is the default. */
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
