import { t } from '../i18n';
import { BUILTIN_STOP_COMMAND } from '../../shared/types';
import { stopBotWork } from '../botChat/botWork';
import type { TelegramContext, TelegramCommandOptions } from './commandOptions';
import { isProviderChatAllowed, mayChat, mayRunFlowCommand, noteUse } from './requestAccess';
import { workKeyOf } from './requestTurns';

export async function handleStopCommand(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  stopWaiting: () => boolean,
): Promise<void> {
  const s = options.getStrings();
  if (!isProviderChatAllowed(ctx, options)) {
    await ctx.reply(t(s, 'telegram.cmd.providerPrivateOnly'));
    return;
  }
  if (!ctx.from || !ctx.chat) return;
  const userId = ctx.from.id;
  const chatId = ctx.chat.id;
  noteUse(options, ctx.from, chatId);
  const asked = options.hasPendingAgentAsk?.(chatId, userId) ?? false;
  const waiting = stopWaiting();
  const running = stopBotWork(workKeyOf(ctx));
  options.onDropAgentAsk?.(chatId, userId);
  if (asked || waiting || running) {
    options.onLog(`[telegram] /${BUILTIN_STOP_COMMAND} from ${userId}`);
    await ctx.reply(t(s, 'bot.stop.done'));
    return;
  }
  if (!(await mayChat(options, userId, chatId))) {
    await ctx.reply(t(s, 'telegram.cmd.accessDenied'));
    return;
  }
  const flow = options.getFlowCommands?.().find((fc) => fc.command === BUILTIN_STOP_COMMAND);
  const taken = flow && await mayRunFlowCommand(options, flow, userId, chatId);
  await ctx.reply([t(s, 'bot.stop.nothing'), ...(taken ? [t(s, 'bot.stop.flowNameTaken')] : [])].join('\n'));
}
