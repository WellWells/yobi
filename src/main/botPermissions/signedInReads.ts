import { loadUserMemory } from '../memory/memoryStore';
import type { UserMemoryState } from '../memory/memoryState';
import type { SignInUse } from '../flow/skills/readAccess';
import { computeBotAdmin, computeBotConnectorChanges, computeBotFlowAdmin, computeBotRights } from './rights';
import { siteAccountServerId } from '../../shared/builtinConnectors';
import { SITE_ACCOUNTS, isBotPlatform } from '../../shared/types';
import type { SiteAccount } from '../../shared/types';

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

export function botSignedInSites(state: UserMemoryState | null, trigger: BotTrigger): SiteAccount[] {
  const { platform, userId, chatId } = trigger;
  if (!isBotPlatform(platform) || !userId || !chatId) return [];
  const { connectors } = computeBotRights(state, platform, userId, chatId);
  if (connectors === 'all') return [...SITE_ACCOUNTS];
  if (connectors === 'none') return [];
  return SITE_ACCOUNTS.filter((site) => connectors.includes(siteAccountServerId(site)));
}

export interface SignInMark {
  use: SignInUse;
  sites: SiteAccount[];
  ownerRun: boolean;
}

function ownerSent(state: UserMemoryState | null, trigger: BotTrigger): boolean {
  const { platform, userId, chatId } = trigger;
  return isBotPlatform(platform) && computeBotConnectorChanges(state, platform, userId, chatId);
}

export async function signInMarkForRun(botRun: boolean, context: Readonly<Record<string, string>>): Promise<SignInMark> {
  if (!botRun) return { use: 'full', sites: [], ownerRun: true };
  const trigger = botTriggerOf(context);
  const state = await loadUserMemory().catch(() => null);
  const use = botSignInUse(state, trigger);
  return { use, sites: use === 'none' ? [] : botSignedInSites(state, trigger), ownerRun: ownerSent(state, trigger) };
}

export async function signInUseForRun(botRun: boolean, context: Readonly<Record<string, string>>): Promise<SignInUse> {
  return (await signInMarkForRun(botRun, context)).use;
}
