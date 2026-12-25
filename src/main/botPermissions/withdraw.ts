import { botWorkKeys, reviewBotWork } from '../botChat/botWork';
import { isBotSelfAccount, parseBotChatKey } from '../memory/memoryContext';
import { loadUserMemory } from '../memory/memoryStore';
import type { BotPlatform } from '../../shared/types';
import { computeBotAdmin, computeBotFlowAdmin, computeBotRights, isBotUserPaired } from './rights';

export async function endWithdrawnBotWork(platform: BotPlatform): Promise<void> {
  const going = () => botWorkKeys().filter((key) => parseBotChatKey(key)?.platform === platform);
  if (going().length === 0) return;
  const state = await loadUserMemory().catch(() => null);
  for (const key of going()) {
    const { userId, chatId } = parseBotChatKey(key)!;
    reviewBotWork(key, {
      rights: computeBotRights(state, platform, userId, chatId),
      paired: isBotUserPaired(platform, userId),
      owner: state !== null && isBotSelfAccount(state, platform, userId),
      admin: computeBotAdmin(state, platform, userId),
      flowAdmin: computeBotFlowAdmin(state, platform, userId, chatId),
    });
  }
}
