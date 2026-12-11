import { config } from '../config';
import { isLineSelfChat } from '../lineSelf/chats';
import { isBotSelfAccount } from '../memory/memoryContext';
import { loadUserMemory } from '../memory/memoryStore';
import type { UserMemoryState } from '../memory/memoryState';
import {
  NO_BOT_RIGHTS,
  botGroupGrantsOf,
  isGrantAvailableOn,
  normalizeGrantList,
  resolveBotRights,
  resolveGroupRights,
  rightsAllowBuiltin,
  unionBotRights,
} from '../../shared/botPermissions';
import type { BotGrant, BotGroupGrant, BotRights } from '../../shared/botPermissions';
import { builtinFlowRight } from '../../shared/builtinFlowRight';
import { BOT_BUILTIN_COMMAND_KEYS } from '../../shared/types';
import type { BotBuiltinCommandKey, BotPlatform } from '../../shared/types';

export function pairedBotUserIds(platform: BotPlatform): string[] {
  return (config[platform]?.pairing.pairedUsers ?? []).map((user) => String(user.userId));
}

export function isBotUserPaired(platform: BotPlatform, userId: string): boolean {
  const id = String(userId ?? '').trim();
  return Boolean(id) && pairedBotUserIds(platform).includes(id);
}

export function getBotGrants(platform: BotPlatform, userId: string): BotGrant[] {
  const id = String(userId ?? '').trim();
  if (!isBotUserPaired(platform, id)) return [];
  return normalizeGrantList(config[platform]?.permissions?.[id], platform);
}

export function isBotUserBlocked(platform: BotPlatform, userId: string): boolean {
  const id = String(userId ?? '').trim();
  return Boolean(id) && (config[platform]?.blockedUsers ?? []).includes(id) && !isBotUserPaired(platform, id);
}

function getGroupGrants(platform: BotPlatform, chatId: string): BotGroupGrant[] | null {
  if (platform === 'lineSelf' && !isLineSelfChat(chatId)) return null;
  return botGroupGrantsOf(platform, config[platform]?.groupPermissions, chatId);
}

function isOwnChat(platform: BotPlatform, userId: string, chatId: string): boolean {
  if (!chatId) return false;
  return chatId === userId || platform === 'lineSelf';
}

function isAdminChat(platform: BotPlatform, userId: string, chatId: string, owner: boolean): boolean {
  if (!chatId) return false;
  return chatId === userId || (platform === 'lineSelf' && owner);
}

export function isBotGroupPending(platform: BotPlatform, chatId: string): boolean {
  const chat = String(chatId ?? '').trim();
  return Boolean(chat) && getGroupGrants(platform, chat) === null;
}

export function computeBotRights(
  state: UserMemoryState | null,
  platform: BotPlatform,
  userId: string,
  chatId: string,
): BotRights {
  const id = String(userId ?? '').trim();
  const chat = String(chatId ?? '').trim();
  if (!id || isBotUserBlocked(platform, id)) return { ...NO_BOT_RIGHTS };
  const isPrivate = Boolean(chat) && chat === id;
  const groupGrants = isPrivate || !chat ? [] : getGroupGrants(platform, chat);
  if (groupGrants === null) return { ...NO_BOT_RIGHTS };
  const paired = isBotUserPaired(platform, id);
  const isOwner = paired && state !== null && isBotSelfAccount(state, platform, id);
  const resolved = paired
    ? resolveBotRights({
      platform,
      isOwner,
      isPrivate: isPrivate || isOwnChat(platform, id, chat),
      grants: getBotGrants(platform, id),
    })
    : { ...NO_BOT_RIGHTS };
  const own = (resolved.admin || resolved.manage || resolved.knowledge !== 'none') && !isAdminChat(platform, id, chat, isOwner)
    ? { ...resolved, admin: false, manage: false, knowledge: 'none' as const }
    : resolved;
  if (isPrivate || !chat) return own;
  return unionBotRights(own, resolveGroupRights(groupGrants));
}

export async function getBotRights(platform: BotPlatform, userId: string, chatId: string): Promise<BotRights> {
  const state = await loadUserMemory().catch(() => null);
  return computeBotRights(state, platform, userId, chatId);
}

export function isTelegramAdminGrant(userId: number): boolean {
  if (!Number.isFinite(userId) || userId <= 0) return false;
  return getBotGrants('telegram', String(userId)).includes('admin');
}

export function computeBotAdmin(state: UserMemoryState | null, platform: BotPlatform, userId: string): boolean {
  const id = String(userId ?? '').trim();
  if (!id || !isBotUserPaired(platform, id)) return false;
  if (state && isBotSelfAccount(state, platform, id)) return true;
  return isGrantAvailableOn('admin', platform) && getBotGrants(platform, id).includes('admin');
}

export async function botOwnerAllowed(platform: BotPlatform, userId: string): Promise<boolean> {
  const id = String(userId ?? '').trim();
  if (!id || !isBotUserPaired(platform, id)) return false;
  const state = await loadUserMemory().catch(() => null);
  return state !== null && isBotSelfAccount(state, platform, id);
}

export function computeBotFlowAdmin(
  state: UserMemoryState | null,
  platform: BotPlatform,
  userId: string,
  chatId: string,
): boolean {
  const id = String(userId ?? '').trim();
  if (!id) return false;
  const owner = state !== null && isBotUserPaired(platform, id) && isBotSelfAccount(state, platform, id);
  return isAdminChat(platform, id, String(chatId ?? '').trim(), owner) && computeBotAdmin(state, platform, id);
}

export function computeBotConnectorChanges(
  state: UserMemoryState | null,
  platform: BotPlatform,
  userId: string,
  chatId: string,
): boolean {
  const id = String(userId ?? '').trim();
  if (!id || !String(chatId ?? '').trim()) return false;
  return isBotUserPaired(platform, id) && state !== null && isBotSelfAccount(state, platform, id);
}

export function computeBotReadsAnywhere(
  state: UserMemoryState | null,
  platform: BotPlatform,
  userId: string,
  chatId: string,
): boolean {
  const id = String(userId ?? '').trim();
  return computeBotConnectorChanges(state, platform, id, chatId) && String(chatId ?? '').trim() === id;
}

export async function botFlowAdminAllowed(platform: BotPlatform, userId: string, chatId: string): Promise<boolean> {
  const state = await loadUserMemory().catch(() => null);
  return computeBotFlowAdmin(state, platform, userId, chatId);
}

async function pairedPrivateRights(platform: BotPlatform): Promise<Array<{ userId: string; rights: BotRights; flowAdmin: boolean }>> {
  const state = await loadUserMemory().catch(() => null);
  return pairedBotUserIds(platform).map((userId) => ({
    userId,
    rights: computeBotRights(state, platform, userId, userId),
    flowAdmin: computeBotFlowAdmin(state, platform, userId, userId),
  }));
}

export async function botChatAllowed(platform: BotPlatform, userId: string, chatId: string): Promise<boolean> {
  return (await getBotRights(platform, userId, chatId)).chat;
}

export async function botDownloadAllowed(platform: BotPlatform, userId: string, chatId: string): Promise<boolean> {
  return (await getBotRights(platform, userId, chatId)).download;
}

export async function botAnalyzeAllowed(platform: BotPlatform, userId: string, chatId: string): Promise<boolean> {
  return (await getBotRights(platform, userId, chatId)).analyze;
}

export async function botFlowAllowed(platform: BotPlatform, flowId: string, userId: string, chatId: string, input = ''): Promise<boolean> {
  const right = builtinFlowRight(flowId, input);
  if (right === null) return true;
  return (await getBotRights(platform, userId, chatId))[right];
}

export async function botBuiltinAllowed(
  platform: BotPlatform,
  key: BotBuiltinCommandKey,
  userId: string,
  chatId: string,
): Promise<boolean> {
  return rightsAllowBuiltin(await getBotRights(platform, userId, chatId), key);
}

interface BotMenuAccess {
  userId: string;
  builtins: BotBuiltinCommandKey[];
  admin: boolean;
  flowAdmin: boolean;
}

export async function pairedMenuAccess(platform: BotPlatform): Promise<BotMenuAccess[]> {
  return (await pairedPrivateRights(platform)).map(({ userId, rights, flowAdmin }) => ({
    userId,
    builtins: BOT_BUILTIN_COMMAND_KEYS.filter((key) => rightsAllowBuiltin(rights, key)),
    admin: rights.admin,
    flowAdmin,
  }));
}
