import type { Context } from 'grammy';
import type { ConversationFlavor } from '@grammyjs/conversations';
import type { PairingUserProfile } from './dmPolicy';
import type {
  AgentChatLine,
  AgentReplyContext,
  BotBuiltinCommandKey,
  BotRunKind,
  BotLlmDirectConfig,
  FlowExecutionResult,
  TelegramReplyTarget,
} from '../../shared/types';
import type { ResolvedBuiltinCommand, ResolvedProviderCommand } from '../providerCommands';
import { isBuiltinFlowId, linkCommandFor, overheardLinkCommand } from '../../shared/builtinFlows';
import type { LinkSiteFilter } from '../../shared/linkRecognition';
import type { BotCommandAccess, BotCommandAccessMode } from '../../shared/botCommandAccess';
import { builtinCommandGrant } from '../../shared/botPermissions';
import { botAccessDeniedText } from '../botPermissions/denial';
import { createBotChatAccess, type BotChatAccess } from '../botChat/access';
import { builtinFlowRight } from '../../shared/builtinFlowRight';
import type { BuiltinFlowRight } from '../../shared/builtinFlowRight';
import { PAGE_ANALYZE_FLOW_ID, pageAnalyzeLink } from '../../shared/pageAnalyzeLine';
import { PLACE_FLOW_ID, placeLineOf } from '../../shared/placeLine';
import { splitChatMessage } from '../botChat/chatMarkdown';
import { botFlowEndText } from '../botChat/texts';
import { linkRequestText } from '../botChat/wakeWord';
import { looksLikePath } from '../botChat/commands';
import { t } from '../i18n';
import { pressedMessageOf, type PressedMessage } from './pressedMessage';
import { claimFlowButton, releaseFlowButton } from './flowButtons';
import type { FlowButtonRecord } from './flowButtons';
import type { GroupAdminDeps } from './groupAdmin';
import type { AccountAdminDeps } from './accountAdmin';
import type { InviteDeps } from './inviteAdmin';
import { createProgressMessage } from './progressMessage';
import { STATUS_EDIT_MS, startTelegramRunClock, type TelegramChatKind } from './runStatus';
import { lineUnderClock } from '../botChat/runProgress';
import { forwardedFromOf, readReplyContext, repliedLinkOf } from './replyContext';
import { asksAboutTheChat, type GroupChatLog } from './groupChatLog';
import { stepProgressMessage } from '../../shared/stepProgress';
import type { StepProgress } from '../../shared/stepProgress';
import type { TelegramCallbackRouter } from './callbackRouter';
import { UNPACED, botPaceNotice, type BotPaceTicket, type BotRequestPace } from '../botRequestPace';
import type { BotMessageSent } from '../botBuiltinCommands';
import { clearRetiredButtons, retireAskButtons } from './askButtons';

export type TelegramContext = Context & ConversationFlavor<Context>;

export interface TelegramTaskRequest {
  command: string;
  prompt: string;
  targetUrl: string;
  replyTarget: TelegramReplyTarget;
  requesterName?: string;
  attachments?: string[];
  uploadFallback?: true;
}

export interface TelegramBuiltinRequest {
  key: BotRunKind;
  input: string;
  targetUrl: string;
  replyTarget: TelegramReplyTarget;
  replyTo?: AgentReplyContext;
  recentChat?: AgentChatLine[];
  chatRecap?: true;
  modelNamed?: true;
  attachments?: string[];
}

export interface TelegramAgentAnswerRequest {
  answer: string;
  replyTarget: TelegramReplyTarget;
}

export interface TelegramCommandOptions {
  consumePairingCode: (
    code: string,
    user: PairingUserProfile,
  ) => { ok: boolean; reason?: string };
  isPairedUser: (userId: number) => boolean;
  isAdminUser: (userId: number) => boolean;
  allowGroupCommands: () => boolean;
  onTaskRequest: (request: TelegramTaskRequest) => Promise<{ taskId: string }>;
  onStatusRequest: () => string;
  onRestartApp?: () => void;
  getLlmDirect: () => BotLlmDirectConfig;
  onLog: (message: string) => void;
  getStrings: () => Record<string, string>;
  getBotUsername?: () => string;
  getProviderCommands: () => ResolvedProviderCommand[];
  getBuiltinCommands: () => ResolvedBuiltinCommand[];
  onBuiltinCommand?: (request: TelegramBuiltinRequest) => Promise<void>;
  canUseBuiltin?: (key: BotBuiltinCommandKey, userId: number, chatId: number) => Promise<boolean>;
  canUseDownloader?: (userId: number, chatId: number) => Promise<boolean>;
  canAnalyze?: (userId: number, chatId: number) => Promise<boolean>;
  linkSites?: () => LinkSiteFilter;
  canChat?: (userId: number, chatId: number) => Promise<boolean>;
  isFlowAdmin?: (userId: number, chatId: number) => Promise<boolean>;
  isBlocked?: (userId: number) => boolean;
  isGroupPending?: (chatId: number) => boolean;
  onPendingGroupSeen?: (group: { id: number; type: 'group' | 'supergroup'; title?: string }) => void;
  groupAdmin?: GroupAdminDeps;
  accountAdmin?: AccountAdminDeps;
  invites?: InviteDeps;
  onUse?: (user: PairingUserProfile, chatId: number) => void;
  hasPendingAgentAsk?: (chatId: number, userId: number, sent?: BotMessageSent) => boolean;
  pendingAgentAskRunId?: (chatId: number, userId: number) => string | null;
  onAgentAnswer?: (request: TelegramAgentAnswerRequest) => Promise<void>;
  callbacks?: TelegramCallbackRouter;
  onDropAgentAsk?: (chatId: number, userId: number) => void;
  onNewConversation?: (chatId: number, userId: number) => Promise<boolean>;
  getFlowCommands?: () => Array<{
    flowId: string;
    command: string;
    description: string;
    inputVariable: string;
    access?: BotCommandAccessMode;
    allowedUserIds: string[];
  }>;
  onFlowCommand?: (
    flowId: string,
    inputVariable: string,
    input: string,
    userId: number,
    chatId: number,
    onProgress?: (progress: StepProgress) => void,
    messageId?: number,
    messageIsInput?: boolean,
    premium?: boolean,
    pressed?: PressedMessage,
  ) => Promise<{ taskId: string; result: Promise<FlowExecutionResult> }>;
  getBotToken?: () => string;
  getEffectiveTargetUrl?: () => string;
  getUploadFallbackUrl?: () => string;
  getByokContextBudgetChars?: () => number;
  groupChat?: GroupChatLog;
  pace?: BotRequestPace;
}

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

function mayUseBuiltin(options: TelegramCommandOptions, key: BotBuiltinCommandKey, userId: number, chatId: number): Promise<boolean> {
  return accessOf(options).mayUseBuiltin(key, String(chatId), String(userId));
}

function mayUseDownloader(options: TelegramCommandOptions, userId: number, chatId: number): Promise<boolean> {
  return accessOf(options).mayDownload(String(chatId), String(userId));
}

function mayRunBuiltin(options: TelegramCommandOptions, right: BuiltinFlowRight, userId: number, chatId: number): Promise<boolean> {
  return accessOf(options).mayRunBuiltin(right, String(chatId), String(userId));
}

function mayRunFlowCommand(options: TelegramCommandOptions, command: BotCommandAccess, userId: number, chatId: number): Promise<boolean> {
  return accessOf(options).mayRunFlowCommand(command, String(chatId), String(userId));
}

function mayChat(options: TelegramCommandOptions, userId: number, chatId: number): Promise<boolean> {
  return accessOf(options).mayChat(String(chatId), String(userId));
}

function noteUse(options: TelegramCommandOptions, from: NonNullable<TelegramContext['from']>, chatId: number): void {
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

function releaseAfter(ticket: BotPaceTicket, run: QueuedFlowRun | undefined): void {
  if (run) void run.settled.finally(ticket.done);
  else ticket.done();
}

async function runQueued(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  command: string,
  logLabel: string,
  run: (replyTarget: TelegramReplyTarget) => Promise<void>,
): Promise<void> {
  if (!ctx.chat || !ctx.from) return;
  const s = options.getStrings();
  let queuedMessageId: number | undefined;
  try {
    const queuedMessage = await ctx.reply(t(s, 'telegram.cmd.queued'));
    queuedMessageId = queuedMessage.message_id;
    await run({
      chatId: ctx.chat.id,
      userId: ctx.from.id,
      requestMessageId: ctx.message?.message_id ?? ctx.callbackQuery?.message?.message_id,
      queuedMessageId: queuedMessage.message_id,
      command,
    });
  } catch (err: unknown) {
    options.onLog(`[telegram] ${logLabel} failed: ${(err as Error).message}`);
    if (queuedMessageId) {
      try {
        await ctx.api.editMessageText(ctx.chat.id, queuedMessageId, t(s, 'telegram.cmd.queueFailed'));
        return;
      } catch {
      }
    }
    await ctx.reply(t(s, 'telegram.cmd.queueFailed'));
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

async function dispatchBuiltin(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  run: BuiltinRun,
  ticket?: BotPaceTicket,
): Promise<void> {
  if (!options.onBuiltinCommand) return;
  const taken = ticket ?? await admitPaced(ctx, options);
  if (!taken) return;
  try {
    await runBuiltin(ctx, options, run);
  } finally {
    taken.done();
  }
}

async function runBuiltin(ctx: TelegramContext, options: TelegramCommandOptions, run: BuiltinRun): Promise<void> {
  const message = run.key === 'agent' ? ctx.message : undefined;
  const replyTo = run.replyTo
    ?? (message && !run.linkFromReply ? readReplyContext(message, options.getBotUsername?.() ?? '') : null);
  const inGroup = ctx.chat?.type === 'group' || ctx.chat?.type === 'supergroup';
  const chatRecap = Boolean(inGroup && options.groupChat && asksAboutTheChat(run.input));
  const recentChat = message
    ? options.groupChat?.contextFor(message, { recap: chatRecap }) ?? []
    : [];
  await runQueued(ctx, options, run.command, `built-in /${run.command}`, async (replyTarget) => {
    await options.onBuiltinCommand?.({
      key: run.key,
      input: run.input,
      targetUrl: run.targetUrl,
      replyTarget,
      ...(replyTo ? { replyTo } : {}),
      ...(recentChat.length > 0 ? { recentChat } : {}),
      ...(chatRecap ? { chatRecap: true as const } : {}),
      ...(run.key === 'agent' && run.command !== 'direct' ? { modelNamed: true as const } : {}),
    });
  });
}

export async function runAgentOnMedia(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  run: { input: string; targetUrl: string; attachments: string[] },
): Promise<void> {
  await runQueued(ctx, options, 'direct', 'media agent run', async (replyTarget) => {
    await options.onBuiltinCommand?.({ key: 'agent', input: run.input, targetUrl: run.targetUrl, replyTarget, attachments: run.attachments });
  });
}

export async function handleAgentAnswer(ctx: TelegramContext, options: TelegramCommandOptions, answer: string): Promise<void> {
  if (!options.onAgentAnswer) return;
  await runQueued(ctx, options, 'agent', 'agent answer', async (replyTarget) => {
    await options.onAgentAnswer?.({ answer, replyTarget });
  });
}

export function telegramSent(message: { message_id?: number; date?: number } | undefined): BotMessageSent {
  return {
    ...(message?.message_id !== undefined ? { messageId: message.message_id } : {}),
    ...(message?.date ? { sentAt: (message.date + 1) * 1_000 } : {}),
  };
}

async function handleTypedAnswer(ctx: TelegramContext, options: TelegramCommandOptions, answer: string): Promise<void> {
  if (ctx.chat && ctx.from) {
    await clearRetiredButtons(ctx.api, retireAskButtons(ctx.chat.id, ctx.from.id), options.getStrings(), answer);
  }
  await handleAgentAnswer(ctx, options, answer);
}

export interface TelegramRequestLine {
  ctx: TelegramContext;
  said: string;
  linkFromReply?: boolean;
  forwardedFrom?: string;
}

export type HoldRequestLine = (line: TelegramRequestLine) => void;

export function requestLineKey(line: TelegramRequestLine): string {
  return `${line.ctx.chat?.id ?? 0}:${line.ctx.from?.id ?? 0}`;
}

async function startRequest(options: TelegramCommandOptions, line: TelegramRequestLine): Promise<void> {
  const { ctx } = line;
  const ticket = await admitPaced(ctx, options);
  if (!ticket) return;
  if (await runLinkFlow(ctx, options, line.said, ticket, !line.linkFromReply)) return;
  const run = {
    key: 'agent' as const,
    input: line.said,
    targetUrl: options.getLlmDirect().targetUrl,
    command: 'direct',
    ...(line.linkFromReply ? { linkFromReply: true } : {}),
  };
  await dispatchBuiltin(ctx, options, run, ticket);
}

function forwardedContext(lines: readonly TelegramRequestLine[]): AgentReplyContext {
  const names = [...new Set(lines.map((line) => line.forwardedFrom ?? '').filter(Boolean))];
  return { from: names.join(', '), text: lines.map((line) => line.said).join('\n\n') };
}

export async function startRequestLines(options: TelegramCommandOptions, lines: readonly TelegramRequestLine[]): Promise<void> {
  const [first] = lines;
  if (!first) return;
  const sites = options.linkSites?.();
  if (lines.length === 1 || lines.every((line) => linkCommandFor(linkRequestText(line.said), sites))) {
    for (const line of lines) await startRequest(options, line);
    return;
  }
  const own = lines.filter((line) => line.forwardedFrom === undefined);
  const forwarded = lines.filter((line) => line.forwardedFrom !== undefined);
  const asked = own.length > 0 && forwarded.length > 0;
  options.onLog(`[telegram] ${lines.length} lines from ${first.ctx.from?.id ?? '?'} taken as one request${asked ? ` (${forwarded.length} forwarded)` : ''}`);
  const ticket = await admitPaced(first.ctx, options);
  if (!ticket) return;
  const onlyForwarded = own.length === 0;
  const run = {
    key: 'agent' as const,
    input: (asked ? own : lines).map((line) => line.said).join(onlyForwarded ? '\n\n' : '\n'),
    targetUrl: options.getLlmDirect().targetUrl,
    command: 'direct',
    ...(asked ? { replyTo: forwardedContext(forwarded) } : {}),
  };
  await dispatchBuiltin(first.ctx, options, run, ticket);
}

export async function handleDirectMessage(ctx: TelegramContext, options: TelegramCommandOptions, hold?: HoldRequestLine): Promise<void> {
  const rawText = ctx.message?.text ?? '';
  const text = rawText.trim();
  if (!text || !ctx.from || !ctx.chat) return;
  const request = async (line: TelegramRequestLine): Promise<void> => {
    if (hold) hold(line);
    else await startRequestLines(options, [line]);
  };

  const answersAgent = options.hasPendingAgentAsk?.(ctx.chat.id, ctx.from.id, telegramSent(ctx.message)) ?? false;

  if (ctx.chat.type === 'private') {
    if (!options.isPairedUser(ctx.from.id)) {
      noteUse(options, ctx.from, ctx.chat.id);
      return;
    }
    if (answersAgent) {
      await handleTypedAnswer(ctx, options, text);
      return;
    }
    const mention = extractBotMention(rawText, ctx.message?.entities, options.getBotUsername?.() ?? '');
    const forwardedFrom = forwardedFromOf(ctx.message, ctx.from.id);
    await request({
      ctx,
      said: (mention.mentioned ? mention.prompt : text) || text,
      ...(forwardedFrom !== undefined ? { forwardedFrom } : {}),
    });
    return;
  }

  if (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup') return;
  if (!options.allowGroupCommands()) return;
  const match = extractBotMention(rawText, ctx.message?.entities, options.getBotUsername?.() ?? '');
  if (!match.mentioned) {
    await runOverheardLink(ctx, options, text);
    return;
  }
  noteUse(options, ctx.from, ctx.chat.id);
  if (!(await mayChat(options, ctx.from.id, ctx.chat.id))) {
    options.onLog(`[telegram] group mention from ${ctx.from.id} in ${ctx.chat.id} — not allowed to use the bot there, ignored`);
    return;
  }
  const repliedLink = match.prompt ? null : repliedLinkOf(ctx.message);
  const prompt = repliedLink ?? match.prompt;
  if (!prompt || (prompt.startsWith('/') && !looksLikePath(prompt))) {
    await ctx.reply(t(options.getStrings(), 'telegram.direct.mentionUsage'));
    return;
  }
  if (answersAgent) {
    await handleTypedAnswer(ctx, options, prompt);
    return;
  }
  await request({ ctx, said: prompt, ...(repliedLink ? { linkFromReply: true } : {}) });
}

async function runLinkFlow(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  said: string,
  ticket: BotPaceTicket,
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

async function runOverheardLink(ctx: TelegramContext, options: TelegramCommandOptions, text: string): Promise<void> {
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

export function extractBotMention(
  text: string,
  entities: Array<{ type: string; offset: number; length: number }> | undefined,
  botUsername: string,
): { mentioned: boolean; prompt: string } {
  if (!botUsername) return { mentioned: false, prompt: '' };
  const needle = `@${botUsername.toLowerCase()}`;
  const tagged = (entities ?? [])
    .filter((e) => e.type === 'mention')
    .filter((e) => text.slice(e.offset, e.offset + e.length).toLowerCase() === needle);
  const ranges = (tagged.length > 0 ? tagged : untaggedMentions(text, botUsername))
    .sort((a, b) => b.offset - a.offset);
  if (ranges.length === 0) return { mentioned: false, prompt: '' };
  let prompt = text;
  for (const range of ranges) {
    prompt = prompt.slice(0, range.offset) + prompt.slice(range.offset + range.length);
  }
  return { mentioned: true, prompt: prompt.trim() };
}

function untaggedMentions(text: string, botUsername: string): Array<{ offset: number; length: number }> {
  if (!/^\w+$/.test(botUsername)) return [];
  const pattern = new RegExp(`(?<!\\w)@${botUsername}(?!\\w)`, 'gi');
  return [...text.matchAll(pattern)].map((m) => ({ offset: m.index, length: m[0].length }));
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

interface QueuedFlowRun {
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
  await ctx.answerCallbackQuery();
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

async function queueFlowCommand(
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
  const tell = async (text: string): Promise<void> => {
    stopClock();
    await status.close();
    try {
      if (statusMsgId !== undefined) {
        await ctx.api.editMessageText(chatId, statusMsgId, text);
        return;
      }
    } catch {
    }
    await ctx.reply(text, quote);
  };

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
      if (!flowResult.success) {
        await tell(botFlowEndText(s, flowResult));
        return;
      }
      const { toAgent } = flowResult;
      const mayAsk = Boolean(toAgent && options.onBuiltinCommand) && await mayChat(options, run.userId, chatId);
      if (toAgent && !mayAsk) {
        await tell(flowResult.finalOutput ?? t(s, 'bot.chat.flowFailed'));
        return;
      }
      if (flowResult.displayText) {
        const [first, ...rest] = splitChatMessage(flowResult.displayText, 4_096, 'plain');
        if (first) await tell(first);
        for (const part of rest) await ctx.reply(part, quote);
        return;
      }
      await status.close();
      if (statusMsgId !== undefined) {
        try {
          await ctx.api.deleteMessage(chatId, statusMsgId);
        } catch {
        }
      }
      if (!toAgent) return;
      const { targetUrl } = options.getLlmDirect();
      await dispatchBuiltin(ctx, options, { key: 'agent', input: toAgent, targetUrl, command: 'direct' }, UNPACED);
    }).catch(async (err: unknown) => {
      options.onLog(`[telegram] flow result failed: ${String(err)}`);
      await tell(t(s, 'bot.chat.flowFailed')).catch(() => {});
    });
    return { settled };
  } catch (err: unknown) {
    options.onLog(`[telegram] flow command /${commandName} failed: ${(err as Error).message}`);
    await tell(t(s, 'bot.chat.flowFailed'));
    return undefined;
  }
}

export function extractCommandPrompt(text: string): string {
  return text.replace(/^[/／]\w+(@\w+)?\s*/i, '').trim();
}

export function ensurePrivateChat(ctx: Context): ctx is Context & { chat: NonNullable<Context['chat']> & { type: 'private' } } {
  return ctx.chat?.type === 'private';
}

export function isProviderChatAllowed(ctx: Context, options: TelegramCommandOptions): boolean {
  return ensurePrivateChat(ctx) || options.allowGroupCommands();
}
