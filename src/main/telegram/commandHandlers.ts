import type { ResolvedBuiltinCommand, ResolvedProviderCommand } from '../providerCommands';
import { builtinCommandGrant } from '../../shared/botPermissions';
import { botAccessDeniedText } from '../botPermissions/denial';
import { t } from '../i18n';
import type { TelegramContext, TelegramCommandOptions } from './commandOptions';
import { mayUseBuiltin, mayRunFlowCommand, mayChat, noteUse, admitPaced, isProviderChatAllowed } from './requestAccess';
import { dispatchBuiltin } from './agentRuns';
import { releaseAfter, queueFlowCommand } from './flowRuns';
import type { QueuedFlowRun } from './flowRuns';

export type { TelegramContext, TelegramTaskRequest, TelegramBuiltinRequest, TelegramAgentAnswerRequest, TelegramCommandOptions } from './commandOptions';
export { accessOf, admitPaced, ensurePrivateChat, isProviderChatAllowed } from './requestAccess';
export { runAgentOnMedia, handleAgentAnswer, sayQueued, telegramSent } from './agentRuns';
export { handleFlowButton } from './flowRuns';
export { requestLineKey, startRequestLines, handleDirectMessage, extractBotMention, groupRequest } from './typedMessages';
export type { TelegramRequestLine, HoldRequestLine } from './typedMessages';

export async function handleProviderCommand(
  ctx: TelegramContext,
  spec: ResolvedProviderCommand,
  options: TelegramCommandOptions,
): Promise<void> {
  if (!isProviderChatAllowed(ctx, options)) {
    await ctx.reply(t(options.getStrings(), 'telegram.cmd.providerPrivateOnly'));
    return;
  }
  if (!ctx.from || !options.isPairedUser(ctx.from.id)) {
    await ctx.reply(t(options.getStrings(), 'telegram.cmd.accessDenied'));
    return;
  }
  if (!ctx.chat) {
    await ctx.reply(t(options.getStrings(), 'telegram.cmd.unknownChat'));
    return;
  }
  const prompt = extractCommandPrompt(ctx.message?.text || '');
  if (!prompt) {
    await ctx.reply(t(options.getStrings(), 'telegram.cmd.usage', { command: spec.command }));
    return;
  }
  await dispatchBuiltin(ctx, options, { key: 'agent', input: prompt, targetUrl: spec.targetUrl, command: spec.command });
}

export async function handleNewCommand(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
): Promise<void> {
  if (!isProviderChatAllowed(ctx, options)) {
    await ctx.reply(t(options.getStrings(), 'telegram.cmd.providerPrivateOnly'));
    return;
  }
  if (!ctx.from || !ctx.chat) return;
  noteUse(options, ctx.from, ctx.chat.id);
  if (!(await mayChat(options, ctx.from.id, ctx.chat.id))) {
    await ctx.reply(t(options.getStrings(), 'telegram.cmd.accessDenied'));
    return;
  }
  const had = (await options.onNewConversation?.(ctx.chat.id, ctx.from.id)) ?? false;
  await ctx.reply(t(options.getStrings(), had ? 'bot.session.cleared' : 'bot.session.alreadyNew'));
}

export async function handleBuiltinCommand(
  ctx: TelegramContext,
  spec: ResolvedBuiltinCommand,
  options: TelegramCommandOptions,
): Promise<void> {
  if (!isProviderChatAllowed(ctx, options)) {
    await ctx.reply(t(options.getStrings(), 'telegram.cmd.providerPrivateOnly'));
    return;
  }
  if (!ctx.from || !ctx.chat) return;
  noteUse(options, ctx.from, ctx.chat.id);
  if (!(await mayChat(options, ctx.from.id, ctx.chat.id))) {
    await ctx.reply(t(options.getStrings(), 'telegram.cmd.accessDenied'));
    return;
  }
  if (!options.onBuiltinCommand) return;
  if (!(await mayUseBuiltin(options, spec.key, ctx.from.id, ctx.chat.id))) {
    options.onLog(`[telegram] /${spec.command} refused for user ${ctx.from.id} — not granted`);
    await ctx.reply(botAccessDeniedText(options.getStrings(), builtinCommandGrant(spec.key)));
    return;
  }

  const input = extractCommandPrompt(ctx.message?.text || '');
  if (!input) {
    await ctx.reply(t(options.getStrings(), 'telegram.cmd.usage', { command: spec.command }));
    return;
  }

  await dispatchBuiltin(ctx, options, { key: spec.key, input, targetUrl: spec.targetUrl, command: spec.command });
}

async function adminGate(ctx: TelegramContext, options: TelegramCommandOptions): Promise<boolean> {
  const s = options.getStrings();
  if (!isProviderChatAllowed(ctx, options)) {
    await ctx.reply(t(s, 'telegram.cmd.providerPrivateOnly'));
    return false;
  }
  if (!ctx.from || !options.isPairedUser(ctx.from.id)) {
    await ctx.reply(t(s, 'telegram.cmd.accessDenied'));
    return false;
  }
  if (!options.isAdminUser(ctx.from.id)) {
    await ctx.reply(t(s, 'telegram.cmd.adminOnly'));
    return false;
  }
  if (ctx.chat?.type !== 'private') {
    await ctx.reply(t(s, 'telegram.cmd.adminPrivateOnly'));
    return false;
  }
  return true;
}

export async function handleStatusCommand(ctx: TelegramContext, options: TelegramCommandOptions): Promise<void> {
  if (!(await adminGate(ctx, options))) return;
  await ctx.reply(options.onStatusRequest());
}

export async function handleRestartCommand(ctx: TelegramContext, options: TelegramCommandOptions): Promise<void> {
  if (!(await adminGate(ctx, options))) return;
  await ctx.reply(t(options.getStrings(), 'telegram.cmd.restartAck'));
  options.onRestartApp?.();
}

export async function handleFlowCommand(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  commandName: string,
): Promise<void> {
  if (!isProviderChatAllowed(ctx, options)) {
    await ctx.reply(t(options.getStrings(), 'telegram.cmd.providerPrivateOnly'));
    return;
  }
  if (!ctx.from || !options.isPairedUser(ctx.from.id)) {
    await ctx.reply(t(options.getStrings(), 'telegram.cmd.accessDenied'));
    return;
  }
  if (!ctx.chat) return;
  const chatId = ctx.chat.id;

  const liveCmds = options.getFlowCommands?.() ?? [];
  const match = liveCmds.find((fc) => fc.command === commandName);
  if (!match) return;
  if (!(await mayRunFlowCommand(options, match, ctx.from.id, chatId))) {
    options.onLog(`[telegram] /${commandName} refused for user ${ctx.from.id} — not on the command's allow list`);
    await ctx.reply(t(options.getStrings(), 'bot.chat.flowNotAllowed'));
    return;
  }

  const input = extractCommandPrompt(ctx.message?.text ?? '');
  const ticket = await admitPaced(ctx, options);
  if (!ticket) return;
  let run: QueuedFlowRun | undefined;
  try {
    run = await queueFlowCommand(ctx, options, { match, input, userId: ctx.from.id, chatId, commandName });
  } finally {
    releaseAfter(ticket, run);
  }
}

export function extractCommandPrompt(text: string): string {
  return text.replace(/^[/／]\w+(@\w+)?\s*/i, '').trim();
}
