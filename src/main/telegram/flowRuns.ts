import { isBuiltinFlowId, linkCommandFor, overheardLinkCommand } from '../../shared/builtinFlows';
import { botAccessDeniedText } from '../botPermissions/denial';
import { builtinFlowRight } from '../../shared/builtinFlowRight';
import { PAGE_ANALYZE_FLOW_ID, pageAnalyzeLink } from '../../shared/pageAnalyzeLine';
import { PLACE_FLOW_ID, placeLineOf } from '../../shared/placeLine';
import { splitChatMessage } from '../botChat/chatMarkdown';
import { botFlowEndText } from '../botChat/texts';
import { linkRequestText } from '../botChat/wakeWord';
import { t } from '../i18n';
import { pressedMessageOf } from './pressedMessage';
import { answerPress } from './callbackRouter';
import { claimFlowButton, releaseFlowButton } from './flowButtons';
import type { FlowButtonRecord } from './flowButtons';
import { createProgressMessage } from './progressMessage';
import { STATUS_EDIT_MS, startTelegramRunClock, type TelegramChatKind } from './runStatus';
import { lineUnderClock } from '../botChat/runProgress';
import { stepProgressMessage } from '../../shared/stepProgress';
import { UNPACED, type BotPaceTicket } from '../botRequestPace';
import { beginBotWork, mayStillChat, mayStillUseBot, type BotWork } from '../botChat/botWork';
import { workKeyOf } from './requestTurns';
import type { TelegramContext, TelegramCommandOptions } from './commandOptions';
import { mayUseDownloader, mayRunBuiltin, mayRunFlowCommand, mayChat, noteUse, admitPaced, isProviderChatAllowed } from './requestAccess';
import { dispatchBuiltin } from './agentRuns';

export function releaseAfter(ticket: BotPaceTicket, run: QueuedFlowRun | undefined): void {
  if (run) void run.settled.finally(ticket.done);
  else ticket.done();
}

export async function runLinkFlow(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  said: string,
  ticket: BotPaceTicket,
  work: BotWork,
  saidInMessage = true,
): Promise<boolean> {
  if (!ctx.from || !ctx.chat || !options.onFlowCommand) return false;
  const text = linkRequestText(said);
  const match = linkCommandFor(text, options.linkSites?.());
  if (!match) return false;
  const right = builtinFlowRight(match.flowId, text) ?? 'download';
  if (!(await mayRunBuiltin(options, right, ctx.from.id, ctx.chat.id))) {
    options.onLog(`[telegram] link from ${ctx.from.id} left to the agent — no ${right} grant`);
    return false;
  }
  if (work.ended()) {
    ticket.done();
    return true;
  }
  options.onLog(`[telegram] link from ${ctx.from.id} → ${match.flowId}`);
  let run: QueuedFlowRun | undefined;
  try {
    run = await queueFlowCommand(ctx, options, {
      match, input: text, userId: ctx.from.id, chatId: ctx.chat.id, commandName: match.command, messageIsInput: saidInMessage,
    });
  } finally {
    releaseAfter(ticket, run);
  }
  return true;
}

export async function runOverheardLink(ctx: TelegramContext, options: TelegramCommandOptions, text: string): Promise<void> {
  if (!ctx.from || !ctx.chat || !options.onFlowCommand || text.startsWith('/')) return;
  const input = linkRequestText(text);
  const command = overheardLinkCommand(input, options.linkSites?.());
  if (!command) return;
  if (!(await mayUseDownloader(options, ctx.from.id, ctx.chat.id))) return;
  noteUse(options, ctx.from, ctx.chat.id);
  const ticket = await admitPaced(ctx, options);
  if (!ticket) return;
  options.onLog(`[telegram] group link from ${ctx.from.id} → ${command.flowId}`);
  let run: QueuedFlowRun | undefined;
  try {
    run = await queueFlowCommand(ctx, options, {
      match: command, input, userId: ctx.from.id, chatId: ctx.chat.id, commandName: command.command, messageIsInput: true,
    });
  } finally {
    releaseAfter(ticket, run);
  }
}

export async function handleFlowButton(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  token: string,
): Promise<void> {
  const s = options.getStrings();
  if (!ctx.from || !ctx.chat) {
    await ctx.answerCallbackQuery({ text: t(s, 'telegram.msg.unidentifiedAccount'), show_alert: true });
    return;
  }
  const claim = claimFlowButton(token, { chatId: ctx.chat.id, userId: ctx.from.id });
  if (!claim.ok) {
    if (claim.reason === 'busy') {
      await ctx.answerCallbackQuery({ text: t(s, 'telegram.flowButton.busy') });
      return;
    }
    const key = claim.reason === 'otherUser' ? 'telegram.flowButton.otherUser' : 'telegram.flowButton.expired';
    await ctx.answerCallbackQuery({ text: t(s, key), show_alert: true });
    return;
  }
  let run: QueuedFlowRun | undefined;
  try {
    const press = { userId: ctx.from.id, chatId: ctx.chat.id };
    const isPlace = claim.record.flowId === PLACE_FLOW_ID;
    if (isPlace && !(await mayChat(options, press.userId, press.chatId))) {
      options.onLog(`[telegram] place button refused for user ${press.userId} — may not use the bot here`);
      await ctx.answerCallbackQuery({ text: t(s, 'telegram.cmd.accessDenied'), show_alert: true });
      return;
    }
    if (!isPlace && claim.record.shared && !(await mayRunBuiltin(options, 'analyze', press.userId, press.chatId))) {
      options.onLog(`[telegram] analysis button refused for user ${press.userId} — no analyze grant`);
      await ctx.answerCallbackQuery({ text: botAccessDeniedText(s, 'analyze'), show_alert: true });
      return;
    }
    run = await pressFlowButton(ctx, options, claim.record, press);
  } finally {
    if (run) void run.settled.finally(() => releaseFlowButton(token));
    else releaseFlowButton(token);
  }
}

export interface QueuedFlowRun {
  settled: Promise<void>;
}

async function pressPageAnalyze(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  record: FlowButtonRecord,
  press: { userId: number; chatId: number },
): Promise<QueuedFlowRun | undefined> {
  const s = options.getStrings();
  if (!(await mayChat(options, press.userId, press.chatId))) {
    options.onLog(`[telegram] page analyze refused for user ${press.userId} — may not use the bot here`);
    await ctx.reply(t(s, 'telegram.cmd.accessDenied'));
    return undefined;
  }
  if (!pageAnalyzeLink(record.input)) {
    await ctx.reply(t(s, 'telegram.flowButton.expired'));
    return undefined;
  }
  const { targetUrl } = options.getLlmDirect();
  return { settled: dispatchBuiltin(ctx, options, { key: 'agent', input: record.input, targetUrl, command: 'direct' }) };
}

function pressPlaceButton(ctx: TelegramContext, options: TelegramCommandOptions, record: FlowButtonRecord): QueuedFlowRun {
  const { targetUrl } = options.getLlmDirect();
  const ticket = placeLineOf(record.input)?.action === 'photos' ? UNPACED : undefined;
  return { settled: dispatchBuiltin(ctx, options, { key: 'agent', input: record.input, targetUrl, command: 'direct' }, ticket) };
}

async function pressFlowButton(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  record: FlowButtonRecord,
  press: { userId: number; chatId: number },
): Promise<QueuedFlowRun | undefined> {
  const s = options.getStrings();
  await answerPress(ctx, options.onLog);
  if (!isProviderChatAllowed(ctx, options)) {
    await ctx.reply(t(s, 'telegram.cmd.providerPrivateOnly'));
    return undefined;
  }
  if (record.flowId === PLACE_FLOW_ID) return pressPlaceButton(ctx, options, record);
  if (record.flowId === PAGE_ANALYZE_FLOW_ID) return pressPageAnalyze(ctx, options, record, press);
  const builtin = isBuiltinFlowId(record.flowId);
  if (!builtin && !options.isPairedUser(press.userId)) {
    await ctx.reply(t(s, 'telegram.cmd.accessDenied'));
    return undefined;
  }
  const right = builtinFlowRight(record.flowId, record.input);
  if (right && !(await mayRunBuiltin(options, right, press.userId, press.chatId))) {
    options.onLog(`[telegram] ${right} button refused for user ${press.userId} — no ${right} grant`);
    await ctx.reply(botAccessDeniedText(s, right));
    return undefined;
  }
  const match = builtin
    ? linkCommandFor(record.input)
    : (options.getFlowCommands?.() ?? []).find((fc) => fc.flowId === record.flowId);
  if (!match) {
    await ctx.reply(t(s, 'telegram.flowButton.expired'));
    return undefined;
  }
  if (!(await mayRunFlowCommand(options, match, press.userId, press.chatId))) {
    options.onLog(`[telegram] button of /${match.command} refused for user ${press.userId} — not on the command's allow list`);
    await ctx.reply(t(s, 'bot.chat.flowNotAllowed'));
    return undefined;
  }
  return queueFlowCommand(ctx, options, {
    match,
    input: record.input,
    userId: press.userId,
    chatId: press.chatId,
    commandName: match.command,
  });
}

export async function queueFlowCommand(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  run: {
    match: { flowId: string; inputVariable: string };
    input: string;
    userId: number;
    chatId: number;
    commandName: string;
    messageIsInput?: boolean;
  },
): Promise<QueuedFlowRun | undefined> {
  const { match, input, chatId, commandName } = run;
  const s = options.getStrings();
  const messageId = ctx.message?.message_id ?? ctx.callbackQuery?.message?.message_id;
  const quote = messageId ? { reply_parameters: { message_id: messageId, allow_sending_without_reply: true } } : {};
  const messageIsInput = !ctx.callbackQuery && (run.messageIsInput ?? (ctx.message?.text ?? '').trim() === input.trim());

  let statusMsgId: number | undefined;
  const kind: TelegramChatKind = chatId === run.userId ? 'private' : 'group';
  const status = createProgressMessage(async (text) => {
    if (statusMsgId === undefined) statusMsgId = (await ctx.api.sendMessage(chatId, text, quote)).message_id;
    else await ctx.api.editMessageText(chatId, statusMsgId, text);
  }, STATUS_EDIT_MS[kind], Date.now, { onLog: options.onLog });
  const startedAt = Date.now();
  let line: string | undefined;
  const render = (): void => {
    if (line === undefined) return;
    status.push(lineUnderClock(line, { elapsedMs: Date.now() - startedAt }, options.getStrings()));
  };
  const stopClock = startTelegramRunClock(() => ctx.api, chatId, kind, render);
  const say = async (text: string): Promise<void> => {
    if (!work.ended()) await ctx.reply(text, quote);
  };
  const tell = async (text: string): Promise<void> => {
    stopClock();
    await status.close();
    if (work.ended()) return;
    const statusId = statusMsgId;
    statusMsgId = undefined;
    try {
      if (statusId !== undefined) {
        await ctx.api.editMessageText(chatId, statusId, text);
        return;
      }
    } catch {
    }
    await say(text);
  };
  const clearStatus = async (): Promise<void> => {
    stopClock();
    await status.close();
    if (statusMsgId === undefined) return;
    try {
      await ctx.api.deleteMessage(chatId, statusMsgId);
    } catch {
    }
  };
  const work = beginBotWork(workKeyOf(ctx), mayStillUseBot);
  work.signal.addEventListener('abort', () => { void clearStatus(); }, { once: true });

  try {
    const { result } = await options.onFlowCommand!(
      match.flowId,
      match.inputVariable,
      input,
      run.userId,
      chatId,
      (progress) => {
        line = stepProgressMessage(progress, (key) => t(s, key));
        render();
      },
      messageId,
      messageIsInput,
      ctx.from?.is_premium === true,
      ...pressedMessageOf(ctx),
    );
    const settled = result.then(async (flowResult) => {
      stopClock();
      const toAgent = flowResult.success ? flowResult.toAgent : undefined;
      const mayAsk = Boolean(toAgent && options.onBuiltinCommand) && await mayChat(options, run.userId, chatId);
      if (work.ended()) {
        options.onLog(`[telegram] flow command /${commandName} of ${run.userId} was ${work.ended()} — its result is not sent`);
        return;
      }
      if (mayAsk) work.needs(mayStillChat);
      if (!flowResult.success) {
        await tell(botFlowEndText(s, flowResult));
        return;
      }
      if (toAgent && !mayAsk) {
        await tell(flowResult.finalOutput ?? t(s, 'bot.chat.flowFailed'));
        return;
      }
      if (flowResult.displayText) {
        const [first, ...rest] = splitChatMessage(flowResult.displayText, 4_096, 'plain');
        if (first) await tell(first);
        for (const part of rest) await say(part);
        return;
      }
      await clearStatus();
      if (!toAgent) return;
      const { targetUrl } = options.getLlmDirect();
      await dispatchBuiltin(ctx, options, { key: 'agent', input: toAgent, targetUrl, command: 'direct' }, UNPACED, work);
    }).catch(async (err: unknown) => {
      options.onLog(`[telegram] flow result failed: ${String(err)}`);
      await tell(t(s, 'bot.chat.flowFailed')).catch(() => {});
    }).finally(work.finish);
    return { settled };
  } catch (err: unknown) {
    options.onLog(`[telegram] flow command /${commandName} failed: ${(err as Error).message}`);
    await tell(t(s, 'bot.chat.flowFailed')).finally(work.finish);
    return undefined;
  }
}
