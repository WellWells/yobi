import { config } from '../config';
import { sendWebNotification } from '../helpers';
import { getLangCache, t } from '../i18n';
import { BOT_PLATFORM_NAMES } from '../../shared/types';
import type { BotPlatform } from '../../shared/types';
import { isBotGroupPending } from './rights';
import { dailyAllowance } from './dailyAllowance';

export const LINE_JOIN_CARDS_DAILY = 3;

const noticed = new Set<string>();
const lineJoinCards = dailyAllowance(LINE_JOIN_CARDS_DAILY);

export function takeLineJoinCard(now: Date = new Date()): boolean {
  return lineJoinCards.take(now);
}

export function notifyBotGroupJoined(platform: BotPlatform, group: { id: string; title?: string }): boolean {
  const id = group.id.trim();
  const key = `${platform}:${id}`;
  if (!id || noticed.has(key) || !isBotGroupPending(platform, id)) return false;
  noticed.add(key);
  if (!config.notifyEvents.botRequests) return true;
  const strings = getLangCache();
  sendWebNotification(
    t(strings, 'bot.group.notify.title'),
    t(strings, 'bot.group.notify.body', { platform: BOT_PLATFORM_NAMES[platform], name: group.title?.trim() || id }),
    'info',
    { id: 'open-bot-settings', label: t(strings, 'bot.group.notify.action') },
  );
  return true;
}

export function __resetGroupJoinNotices(): void {
  noticed.clear();
  lineJoinCards.reset();
}
