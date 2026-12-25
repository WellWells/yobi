import { config, saveConfig } from '../config';
import {
  botGroupGrantsOf,
  isBotChatId,
  isBotGrant,
  isBotGroupGrant,
  isDefaultableGrant,
  isExplicitGrant,
  isGrantAvailableOn,
  normalizeBlockedUsers,
  normalizeDefaultGrantList,
  normalizeGroupGrantList,
  sortBotGrants,
} from '../../shared/botPermissions';
import type {
  BotGrant,
  BotSetBlockedResult,
  BotSetDefaultGrantsResult,
  BotSetGroupPermissionsResult,
  BotSetPermissionsResult,
} from '../../shared/botPermissions';
import { isBotPlatform } from '../../shared/types';
import type { BotPlatform } from '../../shared/types';
import { isBotUserPaired } from './rights';
import { telegramAdminMirror } from './normalize';
import { endWithdrawnBotWork } from './withdraw';

function isPlatform(value: unknown): value is BotPlatform {
  return typeof value === 'string' && isBotPlatform(value);
}

function savePlatform(platform: BotPlatform): void {
  saveConfig({ [platform]: config[platform] });
}

function readUserId(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' ? value.trim() : '';
}

function writePermissions(platform: BotPlatform, permissions: Record<string, BotGrant[]>): void {
  config[platform].permissions = permissions;
  if (platform === 'telegram') {
    config.telegram.adminUserIds = telegramAdminMirror(
      permissions,
      config.telegram.pairing.pairedUsers.map((user) => user.userId),
    );
  }
  savePlatform(platform);
}

function currentPermissions(platform: BotPlatform): Record<string, BotGrant[]> {
  return { ...config[platform].permissions };
}

export function setBotPermissions(request: unknown): BotSetPermissionsResult {
  const body = (request && typeof request === 'object') ? request as Record<string, unknown> : {};
  const { platform } = body;
  const userId = readUserId(body.userId);
  if (!isPlatform(platform) || !userId || !Array.isArray(body.grants)) return { ok: false, reason: 'invalidRequest' };
  if (!isBotUserPaired(platform, userId)) return { ok: false, reason: 'notPaired' };

  const unique = new Set<BotGrant>();
  for (const value of body.grants) {
    const token = typeof value === 'string' ? value.trim() : value;
    if (!isBotGrant(token)) return { ok: false, reason: 'invalidGrant' };
    if (!isGrantAvailableOn(token, platform)) return { ok: false, reason: 'adminUnavailable' };
    unique.add(token);
  }
  const grants = sortBotGrants([...unique]);

  const permissions = currentPermissions(platform);
  if (grants.length > 0) permissions[userId] = grants;
  else delete permissions[userId];
  writePermissions(platform, permissions);
  void endWithdrawnBotWork(platform);
  return { ok: true, grants };
}

export function setBotDefaultGrants(request: unknown): BotSetDefaultGrantsResult {
  const body = (request && typeof request === 'object') ? request as Record<string, unknown> : {};
  const { platform } = body;
  if (!isPlatform(platform) || !Array.isArray(body.grants)) return { ok: false, reason: 'invalidRequest' };

  const unique = new Set<BotGrant>();
  for (const value of body.grants) {
    const token = typeof value === 'string' ? value.trim() : value;
    if (!isBotGrant(token)) return { ok: false, reason: 'invalidGrant' };
    if (isExplicitGrant(token)) return { ok: false, reason: 'explicitGrant' };
    if (!isDefaultableGrant(token)) return { ok: false, reason: 'ownerOnlyGrant' };
    unique.add(token);
  }
  const grants = sortBotGrants([...unique]);

  config[platform].defaultGrants = grants;
  savePlatform(platform);
  return { ok: true, grants };
}

export function grantPairingDefaults(platform: BotPlatform, userId: string): void {
  const id = String(userId ?? '').trim();
  if (!id) return;
  const target = config[platform];
  const defaults = normalizeDefaultGrantList(target.defaultGrants, platform);
  const { [id]: _previous, ...rest } = target.permissions;
  target.permissions = defaults.length > 0 ? { ...rest, [id]: defaults } : rest;
}

export function setBotGroupPermissions(request: unknown): BotSetGroupPermissionsResult {
  const body = (request && typeof request === 'object') ? request as Record<string, unknown> : {};
  const { platform } = body;
  const chatId = readUserId(body.chatId);
  if (!isPlatform(platform) || !chatId || !isBotChatId(chatId)) return { ok: false, reason: 'invalidRequest' };
  if (body.grants !== null && !Array.isArray(body.grants)) return { ok: false, reason: 'invalidRequest' };
  const target = config[platform];
  const map = { ...target.groupPermissions };
  if (body.grants === null) {
    delete map[chatId];
  } else {
    for (const value of body.grants as unknown[]) {
      if (!isBotGroupGrant(typeof value === 'string' ? value.trim() : value)) return { ok: false, reason: 'invalidGrant' };
    }
    map[chatId] = normalizeGroupGrantList(body.grants);
  }
  target.groupPermissions = map;
  savePlatform(platform);
  void endWithdrawnBotWork(platform);
  const grants = botGroupGrantsOf(platform, map, chatId);
  return { ok: true, grants: grants ?? [], pending: grants === null };
}

export function setBotUserBlocked(request: unknown): BotSetBlockedResult {
  const body = (request && typeof request === 'object') ? request as Record<string, unknown> : {};
  const { platform } = body;
  const userId = readUserId(body.userId);
  if (!isPlatform(platform) || !userId || typeof body.blocked !== 'boolean') return { ok: false, reason: 'invalidRequest' };
  if (body.blocked && isBotUserPaired(platform, userId)) return { ok: false, reason: 'paired' };
  const target = config[platform];
  const rest = target.blockedUsers.filter((id) => id !== userId);
  target.blockedUsers = normalizeBlockedUsers(body.blocked ? [...rest, userId] : rest);
  savePlatform(platform);
  void endWithdrawnBotWork(platform);
  return { ok: true, blocked: body.blocked };
}

export function dropBotPermissions(platform: BotPlatform, userId: string): void {
  const id = String(userId ?? '').trim();
  if (!id) return;
  const { [id]: _dropped, ...rest } = config[platform].permissions;
  config[platform].permissions = rest;
  if (platform === 'telegram') {
    config.telegram.adminUserIds = config.telegram.adminUserIds.filter((adminId) => String(adminId) !== id);
  }
  void endWithdrawnBotWork(platform);
}
