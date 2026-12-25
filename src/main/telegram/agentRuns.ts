import type { AgentReplyContext, BotRunKind, TelegramReplyTarget } from '../../shared/types';
import { t } from '../i18n';
import { readReplyContext } from './replyContext';
import { asksAboutTheChat } from './groupChatLog';
import { type BotPaceTicket } from '../botRequestPace';
import type { BotMessageSent } from '../botBuiltinCommands';
import { beginBotWork, type BotWork } from '../botChat/botWork';
import type { TelegramBuiltinRequest, TelegramContext, TelegramCommandOptions } from './commandOptions';
import { admitPaced } from './requestAccess';
import { takePlace, workKeyOf, type Place } from './requestTurns';

export interface Begun {
  place: Place;
  lineId?: number;
}

export async function sayLine(ctx: TelegramContext, options: TelegramCommandOptions, work: BotWork, text: string): Promise<number | undefined> {
  let id: number;
  try {
    id = (await ctx.reply(text)).message_id;
  } catch (err: unknown) {
    options.onLog(`[telegram] could not say where a request stands: ${(err as Error).message}`);
    return undefined;
  }
  const takeBack = (): void => {
    if (ctx.chat) void ctx.api.deleteMessage(ctx.chat.id, id).catch(() => undefined);
  };
  if (work.ended()) takeBack();
  else work.signal.addEventListener('abort', takeBack, { once: true });
  return id;
}

export async function sayQueued(ctx: TelegramContext, options: TelegramCommandOptions, work: BotWork, lineId?: number): Promise<number | undefined> {
  const text = t(options.getStrings(), 'telegram.cmd.queued');
  if (lineId === undefined || !ctx.chat) return sayLine(ctx, options, work, text);
  await ctx.api.editMessageText(ctx.chat.id, lineId, text).catch(() => undefined);
  return lineId;
}

export async function sayInstead(ctx: TelegramContext, lineId: number | undefined, text: string): Promise<void> {
  if (lineId !== undefined && ctx.chat) {
    const chatId = ctx.chat.id;
    if (await ctx.api.editMessageText(chatId, lineId, text).then(() => true, () => false)) return;
    void ctx.api.deleteMessage(chatId, lineId).catch(() => undefined);
  }
  await ctx.reply(text);
}

async function runQueued(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  work: BotWork,
  command: string,
  logLabel: string,
  run: (replyTarget: TelegramReplyTarget) => Promise<void>,
  begun?: Begun,
): Promise<void> {
  if (!ctx.chat || !ctx.from || work.ended()) return;
  const queuedMessageId = await sayQueued(ctx, options, work, begun?.lineId);
  if (work.ended()) return;
  const replyTarget: TelegramReplyTarget = {
    chatId: ctx.chat.id,
    userId: ctx.from.id,
    requestMessageId: ctx.message?.message_id ?? ctx.callbackQuery?.message?.message_id,
    ...(queuedMessageId !== undefined ? { queuedMessageId } : {}),
    command,
  };
  try {
    await (begun?.place ?? takePlace(ctx, 'run', work.signal)).start(() => run(replyTarget));
  } catch (err: unknown) {
    options.onLog(`[telegram] ${logLabel} failed: ${(err as Error).message}`);
    await sayInstead(ctx, queuedMessageId, t(options.getStrings(), 'telegram.cmd.queueFailed'));
  }
}

interface BuiltinRun {
  key: BotRunKind;
  input: string;
  targetUrl: string;
  command: string;
  linkFromReply?: boolean;
  replyTo?: AgentReplyContext;
}

export async function dispatchBuiltin(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  run: BuiltinRun,
  ticket?: BotPaceTicket,
  work: BotWork = beginBotWork(workKeyOf(ctx)),
): Promise<void> {
  try {
    if (!options.onBuiltinCommand) return;
    const taken = ticket ?? await admitPaced(ctx, options);
    if (!taken) return;
    work.signal.addEventListener('abort', taken.done, { once: true });
    try {
      await runBuiltin(ctx, options, run, work);
    } finally {
      taken.done();
    }
  } finally {
    work.finish();
  }
}

export async function runBuiltin(ctx: TelegramContext, options: TelegramCommandOptions, run: BuiltinRun, work: BotWork, begun?: Begun): Promise<void> {
  const message = run.key === 'agent' ? ctx.message : undefined;
  const replyTo = run.replyTo
    ?? (message && !run.linkFromReply ? readReplyContext(message, options.getBotUsername?.() ?? '') : null);
  const inGroup = ctx.chat?.type === 'group' || ctx.chat?.type === 'supergroup';
  const chatRecap = Boolean(inGroup && options.groupChat && asksAboutTheChat(run.input));
  const recentChat = message
    ? options.groupChat?.contextFor(message, { recap: chatRecap }) ?? []
    : [];
  await runQueued(ctx, options, work, run.command, `built-in /${run.command}`, async (replyTarget) => {
    await options.onBuiltinCommand?.({
      work,
      key: run.key,
      input: run.input,
      targetUrl: run.targetUrl,
      replyTarget,
      ...(replyTo ? { replyTo } : {}),
      ...(recentChat.length > 0 ? { recentChat } : {}),
      ...(chatRecap ? { chatRecap: true as const } : {}),
      ...(run.key === 'agent' && run.command !== 'direct' ? { modelNamed: true as const } : {}),
    });
  }, begun);
}

export async function runAgentOnMedia(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  run: Pick<TelegramBuiltinRequest, 'input' | 'targetUrl' | 'attachments' | 'replyTo'>,
  work: BotWork,
  begun: Begun,
): Promise<void> {
  await runQueued(ctx, options, work, 'direct', 'media agent run', async (replyTarget) => {
    await options.onBuiltinCommand?.({ work, key: 'agent', replyTarget, ...run });
  }, begun);
}

export async function handleAgentAnswer(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  answer: string,
  work: BotWork = beginBotWork(workKeyOf(ctx)),
  begun?: Begun,
): Promise<void> {
  const pressed = ctx.callbackQuery?.message?.message_id;
  const sent = pressed === undefined ? telegramSent(ctx.message) : { messageId: pressed + 1 };
  try {
    if (!options.onAgentAnswer) return;
    await runQueued(ctx, options, work, 'agent', 'agent answer', async (replyTarget) => {
      await options.onAgentAnswer?.({ work, answer, replyTarget, sent });
    }, begun);
  } finally {
    work.finish();
  }
}

export function telegramSent(message: { message_id?: number } | undefined): BotMessageSent {
  return message?.message_id !== undefined ? { messageId: message.message_id } : {};
}
