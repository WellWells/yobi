import { compressionOptions } from '../shared/imageTools';
import type {
  BotBuiltinCommand, BotBuiltinCommands, BotByokCommands, BotLlmDirectConfig, BotProviderCommand,
  LinePairedUser, LinePairingState, PendingPairingCode, Provider, SocketBotPlatform, TelegramChannel,
  TelegramChatKind, TelegramPairedUser, TelegramPairingState,
} from '../shared/types';
import {
  AGENT_ASK_TTL_MAX_MINUTES, AGENT_ASK_TTL_MIN_MINUTES, BOT_BUILTIN_COMMAND_KEYS,
  DEFAULT_AGENT_ASK_TTL_MINUTES, PROVIDERS,
} from '../shared/types';
import { normalizeBotPermissions } from './botPermissions/normalize';
import { normalizeBlockedUsers, normalizeDefaultGrantList, normalizeGroupPermissions } from '../shared/botPermissions';
import type { DiscordConfig, LineConfig, LineSelfConfig, SlackConfig, SocketBotConfig, TelegramConfig } from './configTypes';
import { normalizeStoredTarget } from './configModelNormalizers';

export function normalizeLine(raw: unknown, legacyAgentTarget = ''): LineConfig {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<LineConfig>) : {};
  const port = Number(obj.port);
  const pairing = deserializeLinePairingState(obj.pairing);
  const { permissions, permissionsVersion } = normalizeBotPermissions({
    platform: 'line',
    raw: obj.permissions,
    rawVersion: obj.permissionsVersion,
    pairedIds: pairing.pairedUsers.map((user) => user.userId),
  });
  return {
    enabled: Boolean(obj.enabled),
    channelAccessToken: typeof obj.channelAccessToken === 'string' ? obj.channelAccessToken.trim() : '',
    channelSecret: typeof obj.channelSecret === 'string' ? obj.channelSecret.trim() : '',
    port: Number.isFinite(port) && port > 0 && port <= 65_535 ? Math.floor(port) : 3007,
    llmDirect: normalizeLlmDirect(obj.llmDirect, legacyAgentTarget),
    pairing,
    permissions,
    permissionsVersion,
    defaultGrants: normalizeDefaultGrantList(obj.defaultGrants, 'line'),
    groupPermissions: normalizeGroupPermissions(obj.groupPermissions),
    blockedUsers: normalizeBlockedUsers(obj.blockedUsers),
  };
}

function normalizeSocketBot(platform: SocketBotPlatform, obj: Partial<SocketBotConfig>): SocketBotConfig {
  const pairing = deserializeLinePairingState(obj.pairing);
  const { permissions, permissionsVersion } = normalizeBotPermissions({
    platform,
    raw: obj.permissions,
    rawVersion: obj.permissionsVersion,
    pairedIds: pairing.pairedUsers.map((user) => user.userId),
  });
  return {
    enabled: Boolean(obj.enabled),
    llmDirect: normalizeLlmDirect(obj.llmDirect),
    pairing,
    permissions,
    permissionsVersion,
    defaultGrants: normalizeDefaultGrantList(obj.defaultGrants, platform),
    groupPermissions: normalizeGroupPermissions(obj.groupPermissions),
    blockedUsers: normalizeBlockedUsers(obj.blockedUsers),
  };
}

function trimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function normalizeDiscord(raw: unknown): DiscordConfig {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<DiscordConfig>) : {};
  return { ...normalizeSocketBot('discord', obj), botToken: trimmedString(obj.botToken) };
}

export function normalizeSlack(raw: unknown): SlackConfig {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<SlackConfig>) : {};
  return { ...normalizeSocketBot('slack', obj), botToken: trimmedString(obj.botToken), appToken: trimmedString(obj.appToken) };
}

export function normalizeLineSelf(raw: unknown): LineSelfConfig {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<LineSelfConfig>) : {};
  return normalizeSocketBot('lineSelf', obj);
}

export function normalizeLlmDirect(raw: unknown, legacyAgentTarget = ''): BotLlmDirectConfig {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<BotLlmDirectConfig> & { enabled?: unknown }) : {};
  const own = normalizeStoredTarget(obj.targetUrl);
  if (own || obj.enabled !== false) return { targetUrl: own };
  return { targetUrl: normalizeStoredTarget(legacyAgentTarget) };
}

export function legacyAgentCommandTarget(raw: unknown): string {
  const obj = (raw && typeof raw === 'object') ? (raw as Record<string, unknown>) : {};
  const agent = (obj.agent && typeof obj.agent === 'object') ? (obj.agent as Partial<BotBuiltinCommand>) : {};
  return typeof agent.targetUrl === 'string' ? agent.targetUrl : '';
}

function deserializeLinePairingState(raw: unknown): LinePairingState {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<LinePairingState>) : {};
  return {
    pendingCodes: normalizePendingCodes(obj.pendingCodes),
    pairedUsers: normalizeLinePairedUsers(obj.pairedUsers),
  };
}

function normalizePendingCodes(raw: unknown): PendingPairingCode[] {
  if (!Array.isArray(raw)) return [];
  const now = Date.now();
  return raw
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const entry = item as Partial<PendingPairingCode>;
      const code = typeof entry.code === 'string' ? entry.code.trim().toUpperCase() : '';
      const createdAt = typeof entry.createdAt === 'string' ? entry.createdAt : '';
      const expiresAt = typeof entry.expiresAt === 'string' ? entry.expiresAt : '';
      const expiresMs = Date.parse(expiresAt);
      if (!code || !createdAt || !expiresAt || Number.isNaN(expiresMs) || expiresMs <= now) return null;
      return { code, createdAt, expiresAt };
    })
    .filter((item): item is PendingPairingCode => Boolean(item));
}

function normalizeLinePairedUsers(raw: unknown): LinePairedUser[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const users: LinePairedUser[] = [];
  for (const item of raw) {
    const entry = item as Partial<LinePairedUser>;
    const userId = typeof entry.userId === 'string' ? entry.userId.trim() : '';
    if (!userId || seen.has(userId)) continue;
    seen.add(userId);
    users.push({
      userId,
      displayName: typeof entry.displayName === 'string' && entry.displayName.trim() ? entry.displayName.trim() : undefined,
      pairedAt: typeof entry.pairedAt === 'string' && entry.pairedAt ? entry.pairedAt : new Date().toISOString(),
    });
  }
  return users;
}

export function deserializePairingConfig(raw: unknown, legacyAgentTarget = ''): TelegramConfig {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<TelegramConfig>) : {};
  const pairing = deserializePairingState(obj.pairing);
  const adminUserIds = normalizeAdminUserIds(obj.adminUserIds);
  const { permissions, permissionsVersion } = normalizeBotPermissions({
    platform: 'telegram',
    raw: obj.permissions,
    rawVersion: obj.permissionsVersion,
    pairedIds: pairing.pairedUsers.map((user) => String(user.userId)),
    legacyAdminIds: adminUserIds.map(String),
  });
  return {
    enabled: Boolean(obj.enabled),
    botToken: typeof obj.botToken === 'string' ? obj.botToken.trim() : '',
    apiId: normalizeTelegramApiId(obj.apiId),
    apiHash: typeof obj.apiHash === 'string' ? obj.apiHash.trim() : '',
    allowGroupCommands: Boolean(obj.allowGroupCommands),
    replaceLinkMessage: obj.replaceLinkMessage !== false,
    adminUserIds,
    llmDirect: normalizeLlmDirect(obj.llmDirect, legacyAgentTarget),
    pairing,
    channels: normalizeTelegramChannels(obj.channels),
    permissions,
    permissionsVersion,
    defaultGrants: normalizeDefaultGrantList(obj.defaultGrants, 'telegram'),
    groupPermissions: normalizeGroupPermissions(obj.groupPermissions),
    blockedUsers: normalizeBlockedUsers(obj.blockedUsers),
  };
}

export function normalizeTelegramApiId(raw: unknown): number {
  const value = typeof raw === 'string' && /^\s*\d+\s*$/.test(raw) ? Number(raw) : raw;
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export function normalizeTelegramChannels(raw: unknown): TelegramChannel[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const channels: TelegramChannel[] = [];
  for (const item of raw) {
    const entry = (item && typeof item === 'object') ? (item as Partial<TelegramChannel>) : {};
    const chatId = Number(entry.chatId);
    if (!Number.isFinite(chatId) || chatId === 0 || seen.has(chatId)) continue;
    seen.add(chatId);
    const username = typeof entry.username === 'string' ? entry.username.replace(/^@/, '').trim() : '';
    const chatType = normalizeTelegramChatKind(entry.chatType);
    channels.push({
      chatId,
      title: typeof entry.title === 'string' ? entry.title.trim() : '',
      ...(username ? { username } : {}),
      ...(chatType ? { chatType } : {}),
      canPost: entry.canPost === true,
    });
  }
  return channels;
}

function normalizeTelegramChatKind(raw: unknown): TelegramChatKind | undefined {
  if (raw === 'group' || raw === 'supergroup' || raw === 'channel') return raw;
  return undefined;
}

export function normalizeProviderCommands(raw: unknown): Record<Provider, BotProviderCommand> {
  const obj = (raw && typeof raw === 'object') ? (raw as Record<string, unknown>) : {};
  const result = {} as Record<Provider, BotProviderCommand>;
  for (const provider of PROVIDERS) {
    const entry = (obj[provider] && typeof obj[provider] === 'object')
      ? (obj[provider] as Partial<BotProviderCommand>)
      : {};
    result[provider] = {
      enabled: entry.enabled !== false,
      command: typeof entry.command === 'string' ? entry.command.trim() : '',
    };
  }
  return result;
}

export function normalizeBuiltinCommands(raw: unknown): BotBuiltinCommands {
  const obj = (raw && typeof raw === 'object') ? (raw as Record<string, unknown>) : {};
  const ttl = Number((obj as Partial<BotBuiltinCommands>).askTtlMinutes);
  const result = {
    imageToolsEnabled: obj.imageToolsEnabled !== false,
    imageCompression: typeof obj.imageCompression === 'string' && compressionOptions(obj.imageCompression) ? obj.imageCompression : 'optimized',
    askTtlMinutes: Number.isFinite(ttl)
      ? Math.min(AGENT_ASK_TTL_MAX_MINUTES, Math.max(AGENT_ASK_TTL_MIN_MINUTES, Math.round(ttl)))
      : DEFAULT_AGENT_ASK_TTL_MINUTES,
  } as BotBuiltinCommands;
  for (const key of BOT_BUILTIN_COMMAND_KEYS) {
    const entry = (obj[key] && typeof obj[key] === 'object')
      ? (obj[key] as Partial<BotBuiltinCommand>)
      : {};
    result[key] = {
      enabled: entry.enabled !== false,
      command: typeof entry.command === 'string' ? entry.command.trim() : '',
      targetUrl: normalizeStoredTarget(entry.targetUrl),
    };
  }
  return result;
}

export function normalizeBotByokCommands(raw: unknown): BotByokCommands {
  if (!raw || typeof raw !== 'object') return {};
  const result: BotByokCommands = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const trimmed = id.trim();
    if (trimmed && value === false) result[trimmed] = false;
  }
  return result;
}

function normalizeAdminUserIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const ids: number[] = [];
  for (const value of raw) {
    const userId = Number(value);
    if (!Number.isFinite(userId) || userId <= 0 || seen.has(userId)) continue;
    seen.add(userId);
    ids.push(userId);
  }
  return ids;
}

function deserializePairingState(raw: unknown): TelegramPairingState {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<TelegramPairingState>) : {};
  return {
    pendingCodes: normalizePendingCodes(obj.pendingCodes),
    pairedUsers: normalizePairedUsers(obj.pairedUsers),
  };
}

function normalizePairedUsers(raw: unknown): TelegramPairedUser[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const users: TelegramPairedUser[] = [];
  for (const item of raw) {
    const entry = item as Partial<TelegramPairedUser>;
    const userId = Number(entry.userId);
    if (!Number.isFinite(userId) || userId <= 0 || seen.has(userId)) continue;
    seen.add(userId);
    users.push({
      userId,
      username: typeof entry.username === 'string' && entry.username.trim() ? entry.username.trim() : undefined,
      firstName: typeof entry.firstName === 'string' && entry.firstName.trim() ? entry.firstName.trim() : undefined,
      lastName: typeof entry.lastName === 'string' && entry.lastName.trim() ? entry.lastName.trim() : undefined,
      pairedAt: typeof entry.pairedAt === 'string' && entry.pairedAt ? entry.pairedAt : new Date().toISOString(),
    });
  }
  return users;
}
