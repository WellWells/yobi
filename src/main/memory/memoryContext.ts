import { config } from '../config';
import { isBotPlatform } from '../../shared/types';
import type { BotPlatform } from '../../shared/types';
import type { UserMemoryEntry } from '../../shared/userMemory';
import { memoryAccess } from './memoryRules';
import type { MemoryAccess, MemoryAccessContext } from './memoryRules';
import { loadUserMemory } from './memoryStore';
import type { UserMemoryState } from './memoryState';

export function isBotSelfAccount(state: UserMemoryState, platform: BotPlatform, userId: string): boolean {
  const id = (userId ?? '').trim();
  if (!id || !(state.botSelf[platform] ?? []).includes(id)) return false;
  return (config[platform]?.pairing.pairedUsers ?? []).some((user) => String(user.userId) === id);
}

export function botMemoryContext(
  state: UserMemoryState,
  platform: BotPlatform,
  chatId: string,
  userId: string,
): MemoryAccessContext {
  const privateChat = Boolean(chatId) && String(chatId) === String(userId);
  return { surface: 'bot', botSelfPrivate: privateChat && isBotSelfAccount(state, platform, String(userId)) };
}

export function parseBotChatKey(chatKey: string): { platform: BotPlatform; chatId: string; userId: string } | null {
  const [platform, chatId, userId] = (chatKey ?? '').split(':');
  if (!platform || !isBotPlatform(platform) || !chatId || !userId) return null;
  return { platform, chatId, userId };
}

export interface ResolvedMemory {
  access: MemoryAccess;
  entries: UserMemoryEntry[];
  own: boolean;
}

function answersTheUser(ctx: MemoryAccessContext): boolean {
  return ctx.surface !== 'bot' || ctx.botSelfPrivate === true;
}

export async function resolveMemory(
  ctx: MemoryAccessContext | ((state: UserMemoryState) => MemoryAccessContext),
): Promise<ResolvedMemory> {
  const state = await loadUserMemory().catch(() => null);
  if (!state) return { access: 'none', entries: [], own: typeof ctx !== 'function' && answersTheUser(ctx) };
  const resolved = typeof ctx === 'function' ? ctx(state) : ctx;
  const access = memoryAccess(state.enabled, resolved);
  return { access, entries: access === 'none' ? [] : state.entries, own: answersTheUser(resolved) };
}
