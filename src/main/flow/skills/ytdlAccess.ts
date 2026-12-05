import { botFlowAdminAllowed, botOwnerAllowed, getBotRights } from '../../botPermissions/rights';
import { telegramSendLimitBytes } from '../../telegram/largeUpload';
import { config } from '../../config';
import { NO_BOT_RIGHTS } from '../../../shared/botPermissions';
import { botDownloadCapBytes, botDownloadCapKey, normalizeBotDownloadCap, normalizeBotDownloadCaps } from '../../../shared/downloads';
import { LINE_VIDEO_SEND_BYTES, exceedsLimit } from '../../../shared/ytdl';
import type { SizeLimit, YtdlChoice, YtdlDestination } from '../../../shared/ytdl';
import { parseBotPlatform } from '../../../shared/types';
import type { BotPlatform } from '../../../shared/types';

export interface YtdlAccess {
  capped: boolean;
  showPath: boolean;
  preview: boolean;
  capBytes?: number | null;
}

export function botUserCapBytes(): number | null {
  return botDownloadCapBytes(normalizeBotDownloadCap(config.botDownloadCap));
}

const AT_THE_COMPUTER: YtdlAccess = { capped: false, showPath: true, preview: false };

export async function ytdlAccessFor(config: Record<string, string>): Promise<YtdlAccess> {
  const platform = parseBotPlatform(config.__triggerPlatform);
  if (!platform) return AT_THE_COMPUTER;
  const userId = (config.__triggerUserId ?? '').trim();
  const chatId = (config.__triggerChatId ?? '').trim();
  const rights = await getBotRights(platform, userId, chatId).catch(() => NO_BOT_RIGHTS);
  const preview = rights.preview && rights.download;
  const owner = await isOwner(platform, userId);
  const uncapped = owner || rights.admin || (platform === 'lineSelf' && (await botFlowAdminAllowed(platform, userId, chatId).catch(() => false)));
  if (!uncapped) return { capped: true, showPath: false, preview, capBytes: accountCapBytes(platform, userId) };
  const ownChat = Boolean(chatId) && chatId === userId;
  const showPath = ownChat && (platform !== 'lineSelf' || owner);
  return { capped: false, showPath, preview };
}

async function isOwner(platform: BotPlatform, userId: string): Promise<boolean> {
  try {
    return await botOwnerAllowed(platform, userId);
  } catch {
    return false;
  }
}

function accountCapBytes(platform: BotPlatform, userId: string): number | null {
  const own = normalizeBotDownloadCaps(config.botDownloadCaps)[botDownloadCapKey(platform, userId)];
  return own ? botDownloadCapBytes(own) : botUserCapBytes();
}

function capOf(access: YtdlAccess): number | null {
  return access.capBytes !== undefined ? access.capBytes : botUserCapBytes();
}

export function chatSendLimitBytes(destination: 'telegram' | 'lineSelf'): number {
  return destination === 'telegram' ? telegramSendLimitBytes() : LINE_VIDEO_SEND_BYTES;
}

export function chatLimitBytes(access: YtdlAccess, destination: 'telegram' | 'lineSelf'): number {
  const send = chatSendLimitBytes(destination);
  const cap = access.capped ? capOf(access) : null;
  return cap === null ? send : Math.min(cap, send);
}

export function downloadLimitBytes(access: YtdlAccess, destination: YtdlDestination): SizeLimit {
  if (destination !== 'local') return chatLimitBytes(access, destination);
  return access.capped ? capOf(access) : null;
}

export function choicesWithinCap(choices: readonly YtdlChoice[], access: YtdlAccess, limitBytes: SizeLimit): YtdlChoice[] {
  return access.capped ? choices.filter((c) => !exceedsLimit(c, limitBytes)) : [...choices];
}

export function menuChoicesWithinCap(
  listed: readonly YtdlChoice[],
  all: readonly YtdlChoice[],
  access: YtdlAccess,
  limitBytes: SizeLimit,
): YtdlChoice[] {
  const fits = choicesWithinCap(listed, access, limitBytes);
  return fits.length > 0 ? fits : choicesWithinCap(all, access, limitBytes);
}

export function overCap(sizeBytes: number, access: YtdlAccess, limitBytes: SizeLimit): boolean {
  return access.capped && limitBytes !== null && sizeBytes > limitBytes;
}
