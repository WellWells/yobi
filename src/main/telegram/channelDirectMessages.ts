import type { Bot } from 'grammy';
import type { TelegramContext } from './commands';

export function isChannelDirectMessages(chat: unknown): boolean {
  if (!chat || typeof chat !== 'object') return false;
  const { type, is_direct_messages: direct } = chat as Record<string, unknown>;
  return type === 'supergroup' && direct === true;
}

export interface ChannelDirectMessagesOptions {
  onFirstSeen: (chatId: number) => void;
  onLog: (message: string) => void;
}

export function attachChannelDirectMessagesFilter(bot: Bot<TelegramContext>, options: ChannelDirectMessagesOptions): void {
  const seen = new Set<number>();
  bot.use(async (ctx, next) => {
    const chat = ctx.chat;
    if (!chat || !isChannelDirectMessages(chat)) return next();
    if (!seen.has(chat.id)) {
      seen.add(chat.id);
      options.onLog(`[telegram] chat ${chat.id} is a channel's direct messages, not a group — its updates are ignored`);
      options.onFirstSeen(chat.id);
    }
  });
}
