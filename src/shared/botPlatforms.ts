import type { BotGrant, BotGroupGrant } from './botPermissions';
import type { TelegramLargeUploadSnapshot } from './telegramUpload';
import type { PlaceAction } from './placeLine';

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

export type BotRuntimeStatus = 'idle' | 'starting' | 'running' | 'reconnecting' | 'error';

export type TelegramRuntimeStatus = BotRuntimeStatus | 'stopping';

export interface PendingPairingCode {
  code: string;
  createdAt: string;
  expiresAt: string;
}

export function pairingLine(code: string): string {
  return `pair ${code}`;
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
  imageToolsEnabled?: boolean;
  imageCompression?: string;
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
  | { ok: true; accounts: LineAccountView[]; scope: string; message?: string; notice?: string; pcOff?: boolean; unavailable?: boolean; named?: string[] }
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
