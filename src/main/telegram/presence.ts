import type { Bot } from 'grammy';
import type { TelegramContext } from './commands';
import {
  reachabilityFromStatus,
  type BotContactInput,
  type BotContactKind,
  type BotReachability,
} from '../botDirectory';

export interface PresenceEvent {
  contact: BotContactInput;
  reachability: BotReachability;
  joinedGroup: boolean;
}

const OUTSIDE_STATUSES: readonly string[] = ['left', 'kicked'];

export function isGroupJoin(chatType: string, oldStatus: string, reachability: BotReachability): boolean {
  return (chatType === 'group' || chatType === 'supergroup') && OUTSIDE_STATUSES.includes(oldStatus) && reachability === 'ok';
}

export interface PresenceOptions {
  onPresence: (event: PresenceEvent) => void;
  onLog: (message: string) => void;
}

export function attachPresenceTracking(bot: Bot<TelegramContext>, options: PresenceOptions): void {
  bot.on('my_chat_member', (ctx, next) => {
    const update = ctx.myChatMember;
    const chat = update.chat;
    const status = update.new_chat_member.status;
    const kind: BotContactKind = chat.type === 'private' ? 'user' : 'chat';
    const reachability = reachabilityFromStatus(kind, status);

    const contact: BotContactInput = chat.type === 'private'
      ? {
        platform: 'telegram',
        kind: 'user',
        id: String(chat.id),
        ...(chat.username ? { username: chat.username } : {}),
        ...(chat.first_name ? { firstName: chat.first_name } : {}),
        ...(chat.last_name ? { lastName: chat.last_name } : {}),
      }
      : {
        platform: 'telegram',
        kind: 'chat',
        id: String(chat.id),
        ...(chat.title ? { title: chat.title } : {}),
        ...('username' in chat && chat.username ? { username: chat.username } : {}),
        chatType: chat.type,
      };

    options.onPresence({ contact, reachability, joinedGroup: isGroupJoin(chat.type, update.old_chat_member.status, reachability) });
    if (reachability !== 'ok') {
      const label = chat.type === 'private'
        ? `user ${chat.id}`
        : `${chat.type} "${chat.title}"`;
      options.onLog(`[telegram] ${label} is now ${reachability} (status: ${status})`);
    }
    return next();
  });
}
