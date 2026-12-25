import type { Context } from 'grammy';
import type { BotBuiltinCommandKey } from '../../shared/types';
import type { BotCommandAccess } from '../../shared/botCommandAccess';
import { createBotChatAccess, type BotChatAccess } from '../botChat/access';
import type { BuiltinFlowRight } from '../../shared/builtinFlowRight';
import { UNPACED, botPaceNotice, type BotPaceTicket } from '../botRequestPace';
import type { TelegramContext, TelegramCommandOptions } from './commandOptions';

export function accessOf(options: TelegramCommandOptions): BotChatAccess {
  const { canChat, canUseBuiltin, canUseDownloader, canAnalyze, isFlowAdmin } = options;
  const paired = (userId: string): boolean => options.isPairedUser(Number(userId));
  return createBotChatAccess({
    logTag: '[telegram]',
    onLog: options.onLog,
    isPairedUser: paired,
    ...(canChat ? { canChat: (chatId: string, userId: string) => canChat(Number(userId), Number(chatId)) } : {}),
    ...(canUseBuiltin ? { canUseBuiltin: (key: BotBuiltinCommandKey, chatId: string, userId: string) => canUseBuiltin(key, Number(userId), Number(chatId)) } : {}),
    ...(canUseDownloader ? { canUseDownloader: (chatId: string, userId: string) => canUseDownloader(Number(userId), Number(chatId)) } : {}),
    ...(canAnalyze ? { canAnalyze: (chatId: string, userId: string) => canAnalyze(Number(userId), Number(chatId)) } : {}),
    ...(isFlowAdmin ? { isFlowAdmin: (chatId: string, userId: string) => isFlowAdmin(Number(userId), Number(chatId)) } : {}),
  }, paired);
}

export function mayUseBuiltin(options: TelegramCommandOptions, key: BotBuiltinCommandKey, userId: number, chatId: number): Promise<boolean> {
  return accessOf(options).mayUseBuiltin(key, String(chatId), String(userId));
}

export function mayUseDownloader(options: TelegramCommandOptions, userId: number, chatId: number): Promise<boolean> {
  return accessOf(options).mayDownload(String(chatId), String(userId));
}

export function mayRunBuiltin(options: TelegramCommandOptions, right: BuiltinFlowRight, userId: number, chatId: number): Promise<boolean> {
  return accessOf(options).mayRunBuiltin(right, String(chatId), String(userId));
}

export function mayRunFlowCommand(options: TelegramCommandOptions, command: BotCommandAccess, userId: number, chatId: number): Promise<boolean> {
  return accessOf(options).mayRunFlowCommand(command, String(chatId), String(userId));
}

export function mayChat(options: TelegramCommandOptions, userId: number, chatId: number): Promise<boolean> {
  return accessOf(options).mayChat(String(chatId), String(userId));
}

export function noteUse(options: TelegramCommandOptions, from: NonNullable<TelegramContext['from']>, chatId: number): void {
  if (options.isPairedUser(from.id)) return;
  options.onUse?.(
    { userId: from.id, ...(from.username ? { username: from.username } : {}), ...(from.first_name ? { firstName: from.first_name } : {}), ...(from.last_name ? { lastName: from.last_name } : {}) },
    chatId,
  );
}

export async function admitPaced(ctx: TelegramContext, options: TelegramCommandOptions): Promise<BotPaceTicket | null> {
  if (!options.pace || !ctx.from) return UNPACED;
  const date = ctx.callbackQuery ? undefined : ctx.msg?.date;
  const sentAt = date ? date * 1_000 : Date.now();
  const verdict = options.pace.admit(String(ctx.from.id), { sentAt, paired: options.isPairedUser(ctx.from.id) });
  if (verdict.ok) return verdict;
  options.onLog(`[telegram] request from ${ctx.from.id} not taken — ${verdict.reason}${verdict.tell ? '' : ' (already told)'}`);
  if (verdict.tell) {
    const messageId = ctx.msg?.message_id;
    await ctx.reply(
      botPaceNotice(options.getStrings(), verdict),
      messageId ? { reply_parameters: { message_id: messageId, allow_sending_without_reply: true } } : {},
    ).catch(() => {});
  }
  return null;
}

export function ensurePrivateChat(ctx: Context): ctx is Context & { chat: NonNullable<Context['chat']> & { type: 'private' } } {
  return ctx.chat?.type === 'private';
}

export function isProviderChatAllowed(ctx: Context, options: TelegramCommandOptions): boolean {
  return ensurePrivateChat(ctx) || options.allowGroupCommands();
}
