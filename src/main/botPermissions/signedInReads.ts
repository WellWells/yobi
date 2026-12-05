import { loadUserMemory } from '../memory/memoryStore';
import type { UserMemoryState } from '../memory/memoryState';
import type { SignInUse } from '../flow/skills/readAccess';
import { computeBotAdmin, computeBotFlowAdmin } from './rights';
import { isBotPlatform } from '../../shared/types';

export interface BotTrigger {
  platform: string;
  userId: string;
  chatId: string;
}

export function botTriggerOf(context: Readonly<Record<string, string>>): BotTrigger {
  return {
    platform: context['bot.triggerPlatform'] ?? '',
    userId: context['bot.triggerUserId'] ?? '',
    chatId: context['bot.triggerChatId'] ?? '',
  };
}

export function botSignInUse(state: UserMemoryState | null, trigger: BotTrigger): SignInUse {
  const { platform, userId, chatId } = trigger;
  if (!isBotPlatform(platform) || !userId || !chatId) return 'none';
  if (computeBotFlowAdmin(state, platform, userId, chatId)) return 'full';
  return computeBotAdmin(state, platform, userId) ? 'posts' : 'others';
}

export async function signInUseForRun(botRun: boolean, context: Readonly<Record<string, string>>): Promise<SignInUse> {
  if (!botRun) return 'full';
  const trigger = botTriggerOf(context);
  const state = await loadUserMemory().catch(() => null);
  return botSignInUse(state, trigger);
}
