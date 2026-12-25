import { Bot } from 'grammy';
import { conversations, createConversation } from '@grammyjs/conversations';
import { t } from '../i18n';
import { wholeCharsWithin } from '../../shared/textBudget';
import { BOT_OWN_COMMANDS, BUILTIN_NEW_COMMAND, BUILTIN_STOP_COMMAND } from '../../shared/types';
import type { BotBuiltinCommandKey } from '../../shared/types';
import { isBotCommandAllowed, isBotCommandRestricted, normalizeAllowedUserIds } from '../../shared/botCommandAccess';
import type { BotCommandAccessMode } from '../../shared/botCommandAccess';
import {
  handleBuiltinCommand,
  handleDirectMessage,
  handleNewCommand,
  handleAgentAnswer,
  handleFlowButton,
  handleFlowCommand,
  handleProviderCommand,
  handleRestartCommand,
  handleStatusCommand,
  groupRequest,
  requestLineKey,
  startRequestLines,
  type TelegramCommandOptions,
  type TelegramContext,
  type TelegramRequestLine,
} from './commandHandlers';
import { handleInitCommand, handleStartCommand, pairingConversation } from './pairing';
import { handleHelpCommand } from './helpCommand';
import { handleStopCommand } from './stopCommand';
import { untilWorkBegins } from './requestTurns';
import {
  BOT_HELP_COMMAND,
  isStopLine,
  looksLikePath,
  parseBotCommand,
  resolveProviderAlias,
  resolveProviderTarget,
} from '../botChat/commands';
import { createMediaIntake, type MediaIntake } from './mediaIntake';
import { createMessageBurst } from '../botChat/messageBurst';
import { activeBotRun, botBusyOutcome, botRunBusyReply, botRunKey, repeatsRunningRequest } from '../botChat/activeRuns';
import { getErrorMessage } from './errors';
import { classifySendFailure } from '../botDirectory/state';
import { offerTelegramMessage } from './messageSource';
import { FLOW_BUTTON_CB_PREFIX, parseFlowButtonCallback } from './flowButtons';
import { GROUP_ADMIN_CB_PREFIX, handleGroupAdminCallback, handleGroupsCommand } from './groupAdmin';
import { handleAccountAdminCallback, handleUsersCommand } from './accountAdmin';
import { ACCOUNT_ADMIN_CB_PREFIX } from './accountAdminViews';
import { INVITE_CB_PREFIX, handleInviteCallback, handleInviteCommand } from './inviteAdmin';
import { ASK_BUTTON_CB_PREFIX, handleAskButton } from './askButtons';
import { MEMORY_UNDO_CB_PREFIX, handleMemoryUndoButton } from './memoryUndo';
import { handlePairingRequest, isUnpairedPrivate } from './pairingRequest';
import type { ResolvedBuiltinCommand, ResolvedProviderCommand } from '../providerCommands';

export type {
  TelegramCommandOptions,
  TelegramContext,
  TelegramTaskRequest,
} from './commandHandlers';

export function attachTelegramHandlers(
  bot: Bot<TelegramContext>,
  options: TelegramCommandOptions,
): MediaIntake {
  const pendingSeen = new Set<number>();
  let menusRefreshing = false;
  bot.use(async (ctx, next) => {
    if (ctx.from && options.isBlocked?.(ctx.from.id)) {
      options.onLog(`[telegram] update from blocked user ${ctx.from.id} — ignored`);
      return;
    }
    const chat = ctx.chat;
    if (chat && (chat.type === 'group' || chat.type === 'supergroup') && options.isGroupPending?.(chat.id)) {
      if (!pendingSeen.has(chat.id)) {
        pendingSeen.add(chat.id);
        options.onLog(`[telegram] ${chat.type} ${chat.id} waits for the owner's approval in settings — its updates are ignored`);
        options.onPendingGroupSeen?.({ id: chat.id, type: chat.type, ...(chat.title ? { title: chat.title } : {}) });
      }
      return;
    }
    if (chat) pendingSeen.delete(chat.id);
    if (chat?.type === 'private' && unopenedChats.has(chat.id) && !menusRefreshing) {
      menusRefreshing = true;
      void options.onPrivateChatOpened?.().finally(() => { menusRefreshing = false; });
    }
    const said = ctx.message ?? ctx.editedMessage;
    if (said && options.allowGroupCommands()) options.groupChat?.record(said);
    offerTelegramMessage(ctx, () => options.getBotToken?.() ?? '', options.onLog);
    if (ctx.msg?.sender_chat?.type === 'channel' && chat?.type !== 'channel' && !ctx.msg.is_automatic_forward) {
      options.onLog(`[telegram] message posted as channel ${ctx.msg.sender_chat.id} in ${chat?.id} — not answered`);
      return;
    }
    await next();
  });
  bot.use(conversations());
  bot.use(createConversation((conversation, ctx) => pairingConversation(conversation, ctx, options), 'pairing-init'));
  bot.use((ctx, next) => untilWorkBegins(ctx, next, (err) => {
    options.onLog(`[telegram] request failed: ${getErrorMessage(err)}`);
  }));

  const burst = createMessageBurst<TelegramRequestLine>((_key, lines) => startRequestLines(options, lines)
    .catch((err: unknown) => options.onLog(`[telegram] request failed: ${getErrorMessage(err)}`)));
  const media = createMediaIntake(options);
  bot.on('message:text', async (ctx, next) => {
    if (!asksToStop(ctx, options)) return next();
    await handleStopCommand(ctx, options, () => {
      const lines = burst.drop(requestLineKey({ ctx }));
      return media.stop(ctx) || lines;
    });
  });
  bot.on('message:text', async (ctx, next) => {
    if (!await media.handleImageText(ctx)) return next();
  });

  const command = (name: string, handle: (ctx: TelegramContext, opts: TelegramCommandOptions) => Promise<void>): void => {
    bot.command(name, async (ctx) => {
      leaveQuestion(ctx, options);
      await handle(ctx, options);
    });
  };
  command('start', handleStartCommand);
  command('init', handleInitCommand);
  command('status', handleStatusCommand);
  command('restart', handleRestartCommand);
  command('groups', handleGroupsCommand);
  command('users', handleUsersCommand);
  command('invite', handleInviteCommand);
  const cutLines = (ctx: TelegramContext): void => burst.cut(requestLineKey({ ctx }));
  command(BUILTIN_NEW_COMMAND, (ctx, opts) => {
    cutLines(ctx);
    return handleNewCommand(ctx, opts);
  });

  bot.command(BOT_HELP_COMMAND, async (ctx) => {
    await handleHelpCommand(ctx, options);
  });

  bot.on('message:entities:bot_command', async (ctx, next) => {
    const name = readLeadingCommand(ctx, options.getBotUsername?.() ?? '');
    if (!name) return next();
    if (await runChatCommand(ctx, options, name)) return;
    return next();
  });

  const callbacks = options.callbacks;
  if (callbacks) {
    const answered = (handle: (ctx: TelegramContext, opts: TelegramCommandOptions) => Promise<boolean>) =>
      async (ctx: TelegramContext): Promise<void> => {
        if (!(await handle(ctx, options))) await ctx.answerCallbackQuery().catch(() => undefined);
      };
    callbacks.register(GROUP_ADMIN_CB_PREFIX, answered(handleGroupAdminCallback));
    callbacks.register(ACCOUNT_ADMIN_CB_PREFIX, answered(handleAccountAdminCallback));
    callbacks.register(INVITE_CB_PREFIX, answered(handleInviteCallback));
    callbacks.register(FLOW_BUTTON_CB_PREFIX, async (ctx) => {
      const token = parseFlowButtonCallback(ctx.callbackQuery?.data);
      if (token) await handleFlowButton(ctx, options, token);
      else await ctx.answerCallbackQuery().catch(() => undefined);
    });
    callbacks.register(ASK_BUTTON_CB_PREFIX, (ctx, payload) => handleAskButton(ctx, payload, {
      getStrings: options.getStrings,
      pendingRunId: (chatId, userId) => options.pendingAgentAskRunId?.(chatId, userId) ?? null,
      answer: (pressed, answer) => handleAgentAnswer(pressed, options, answer),
      onLog: options.onLog,
    }));
    callbacks.register(MEMORY_UNDO_CB_PREFIX, (ctx, payload) => handleMemoryUndoButton(ctx, payload, {
      getStrings: options.getStrings,
      onLog: options.onLog,
    }));
    bot.on('callback_query:data', (ctx) => callbacks.dispatch(ctx));
  }

  const hold = (line: TelegramRequestLine): void => {
    if (tellStillWorking(line, options)) return;
    if (!burst.add(requestLineKey(line), line)) options.onLog(`[telegram] line from ${line.ctx.from?.id ?? '?'} dropped — too many waiting`);
  };

  bot.on('message:text', async (ctx) => {
    const text = ctx.message?.text ?? '';
    const hasLeadingCommand = ctx.message?.entities?.some((e) => e.type === 'bot_command' && e.offset === 0);
    if (isUnpairedPrivate(ctx, options)) {
      await handlePairingRequest(ctx, options);
      return;
    }
    if (hasLeadingCommand && !looksLikePath(text)) {
      if (ctx.chat?.type === 'private' && ctx.from && options.isPairedUser(ctx.from.id)) {
        await ctx.reply(t(options.getStrings(), 'telegram.cmd.unknownCommand'));
      }
      return;
    }
    if (!hasLeadingCommand) {
      const typed = parseBotCommand(text, (name) => knowsChatCommand(options, name));
      if (typed?.name === BUILTIN_NEW_COMMAND) cutLines(ctx);
      if (typed && await runChatCommand(ctx, options, typed.name)) return;
    }
    if (await media.handleReply(ctx)) return;
    await handleDirectMessage(ctx, options, hold);
  });

  const orRequest = (handle: (ctx: TelegramContext) => Promise<void>) => async (ctx: TelegramContext): Promise<void> => {
    if (isUnpairedPrivate(ctx, options)) {
      await handlePairingRequest(ctx, options);
      return;
    }
    await handle(ctx);
  };
  bot.on(
    ['message:animation', 'message:sticker'],
    orRequest((ctx) => media.handleUnsupported(ctx)),
  );
  bot.on(
    ['message:photo', 'message:document', 'message:voice', 'message:audio', 'message:video', 'message:video_note'],
    orRequest((ctx) => media.handle(ctx)),
  );
  bot.on('message:file', orRequest((ctx) => media.handleUnsupported(ctx)));

  return {
    ...media,
    dispose: () => {
      media.dispose();
      const dropped = burst.dispose();
      if (dropped > 0) options.onLog(`[telegram] ${dropped} waiting line(s) dropped — the bot stopped`);
    },
  };
}

function tellStillWorking(line: TelegramRequestLine, options: TelegramCommandOptions): boolean {
  const { ctx } = line;
  const chatId = ctx.chat?.id;
  const userId = ctx.from?.id;
  if (chatId === undefined || userId === undefined) return false;
  const run = activeBotRun(botRunKey('telegram', String(chatId), String(userId)));
  if (!run) return false;
  const repeat = !line.forwardedFrom && !line.linkFromReply && repeatsRunningRequest(line.said, run);
  const paceRefuses = !options.isPairedUser(userId) && (options.pace?.holdsTurn(String(userId)) ?? false);
  const outcome = botBusyOutcome(repeat, paceRefuses);
  const reply = botRunBusyReply(run, outcome, options.getStrings());
  if (reply) {
    const messageId = ctx.message?.message_id;
    void ctx.reply(reply, messageId ? { reply_parameters: { message_id: messageId, allow_sending_without_reply: true } } : {})
      .catch((err: unknown) => options.onLog(`[telegram] could not say the last request is still running: ${getErrorMessage(err)}`));
  }
  if (outcome === 'repeat') options.onLog(`[telegram] line from ${userId} repeats the request still running — not queued again`);
  if (outcome === 'refused') options.onLog(`[telegram] line from unpaired ${userId} while the last request runs — not taken`);
  return outcome !== 'queued';
}

function asksToStop(ctx: TelegramContext, options: TelegramCommandOptions): boolean {
  const text = ctx.message?.text ?? '';
  const entities = ctx.message?.entities;
  const botUsername = options.getBotUsername?.() ?? '';
  if (entities?.some((e) => e.type === 'bot_command' && e.offset === 0)) {
    return readLeadingCommand(ctx, botUsername) === BUILTIN_STOP_COMMAND;
  }
  const asked = groupRequest(text, entities, botUsername);
  return isStopLine(asked.mentioned ? asked.prompt : text);
}

function leaveQuestion(ctx: TelegramContext, options: TelegramCommandOptions): void {
  if (ctx.chat && ctx.from) options.onDropAgentAsk?.(ctx.chat.id, ctx.from.id);
}

function readLeadingCommand(ctx: TelegramContext, botUsername: string): string | null {
  const text = ctx.message?.text;
  const entity = ctx.message?.entities?.find((e) => e.type === 'bot_command' && e.offset === 0);
  if (!text || !entity) return null;
  const [name, target] = text.slice(1, entity.length).split('@');
  if (target && botUsername && target.toLowerCase() !== botUsername.toLowerCase()) return null;
  return name.toLowerCase();
}

const TELEGRAM_RESERVED: ReadonlySet<string> = new Set([
  'start', 'init', 'status', 'restart', 'groups', 'users', 'invite', BUILTIN_NEW_COMMAND, BUILTIN_STOP_COMMAND,
]);

function providerTargetFor(options: TelegramCommandOptions, name: string): ResolvedProviderCommand | null {
  return resolveProviderTarget({ name, argument: '' }, options.getProviderCommands(), TELEGRAM_RESERVED);
}

function providerAliasFor(options: TelegramCommandOptions, name: string): ResolvedProviderCommand | null {
  return resolveProviderAlias({ name, argument: '' }, options.getProviderCommands(), TELEGRAM_RESERVED);
}

function providerCommandFor(options: TelegramCommandOptions, name: string): ResolvedProviderCommand | null {
  return providerTargetFor(options, name) ?? providerAliasFor(options, name);
}

function knowsChatCommand(options: TelegramCommandOptions, name: string): boolean {
  if (name === BUILTIN_NEW_COMMAND || name === BOT_HELP_COMMAND) return true;
  return providerCommandFor(options, name) !== null
    || options.getBuiltinCommands().some((spec) => spec.command === name)
    || (options.onFlowCommand !== undefined && (options.getFlowCommands?.() ?? []).some((fc) => fc.command === name));
}

async function runChatCommand(ctx: TelegramContext, options: TelegramCommandOptions, name: string): Promise<boolean> {
  if (name === BOT_HELP_COMMAND) {
    await handleHelpCommand(ctx, options);
    return true;
  }
  leaveQuestion(ctx, options);
  if (name === BUILTIN_NEW_COMMAND) {
    await handleNewCommand(ctx, options);
    return true;
  }
  const provider = providerTargetFor(options, name);
  if (provider) {
    await handleProviderCommand(ctx, provider, options);
    return true;
  }
  const builtin = options.getBuiltinCommands().find((spec) => spec.command === name);
  if (builtin) {
    await handleBuiltinCommand(ctx, builtin, options);
    return true;
  }
  if (options.onFlowCommand && options.getFlowCommands?.().some((fc) => fc.command === name)) {
    await handleFlowCommand(ctx, options, name);
    return true;
  }
  const alias = providerAliasFor(options, name);
  if (alias) {
    await handleProviderCommand(ctx, alias, options);
    return true;
  }
  return false;
}

export interface MenuFlowCommand {
  command: string;
  description: string;
  access?: BotCommandAccessMode;
  allowedUserIds?: readonly string[];
}

export interface MenuAccountAccess {
  userId: number;
  builtins: readonly BotBuiltinCommandKey[];
  admin: boolean;
  flowAdmin?: boolean;
}

export interface CommandMenuOptions {
  imageToolsEnabled?: boolean;
  pairedUserIds?: readonly number[];
  accounts?: readonly MenuAccountAccess[];
  onLog?: (message: string) => void;
}

type MenuEntry = { command: string; description: string };

const ADMIN_MENU_COMMANDS = ['status', 'restart'] as const;

const MANAGER_MENU_COMMANDS = ['groups', 'users', 'invite'] as const;

const chatScopedMenus = new Set<number>();
const unopenedChats = new Set<number>();

export async function syncPrivateCommands(
  bot: Bot<TelegramContext>,
  allowGroupCommands: boolean,
  strings: Record<string, string> = {},
  providerCommands: ResolvedProviderCommand[] = [],
  flowCommands: MenuFlowCommand[] = [],
  builtinCommands: ResolvedBuiltinCommand[] = [],
  menuOptions: CommandMenuOptions = {},
): Promise<void> {
  const head: MenuEntry[] = [
    { command: 'start', description: t(strings, 'telegram.commands.start') },
    { command: 'init', description: t(strings, 'telegram.commands.init') },
  ];
  const admin: MenuEntry[] = ADMIN_MENU_COMMANDS.map((command) => ({
    command,
    description: t(strings, `telegram.commands.${command}`),
  }));
  const manage: MenuEntry[] = MANAGER_MENU_COMMANDS.map((command) => ({
    command,
    description: t(strings, `telegram.commands.${command}`),
  }));
  const common: MenuEntry[] = [
    { command: BUILTIN_NEW_COMMAND, description: t(strings, 'telegram.commands.new') },
    { command: BUILTIN_STOP_COMMAND, description: t(strings, 'telegram.commands.stop') },
    ...(menuOptions.imageToolsEnabled !== false ? [{ command: 'image', description: t(strings, 'bot.chat.image.command') }] : []),
    ...providerCommands.map((pc) => ({
      command: pc.command,
      description: clampDescription(pc.descriptionKey ? t(strings, pc.descriptionKey) : (pc.description || pc.command)),
    })),
  ];
  const listed = flowCommands.filter((fc) => /^[a-z0-9_]+$/.test(fc.command) && !BOT_OWN_COMMANDS.includes(fc.command));
  const restricted = listed.filter((fc) => isBotCommandRestricted(fc));
  const toMenu = (fc: MenuFlowCommand): MenuEntry => ({ command: fc.command, description: clampDescription(fc.description || fc.command) });
  const openFlows = listed.filter((fc) => !restricted.includes(fc)).map(toMenu);
  const commands = [...head, ...common, ...openFlows];
  await bot.api.setMyCommands(commands, { scope: { type: 'all_private_chats' } });
  if (allowGroupCommands) {
    await bot.api.setMyCommands(commands, { scope: { type: 'all_group_chats' } });
  } else {
    await bot.api.setMyCommands([], { scope: { type: 'all_group_chats' } });
  }
  const ownMenu = (chatId: number): MenuEntry[] | null => {
    const access = menuOptions.accounts?.find((entry) => entry.userId === chatId);
    const builtins = builtinCommands
      .filter((bc) => access?.builtins.includes(bc.key))
      .map((bc) => ({ command: bc.command, description: clampDescription(t(strings, bc.descriptionKey)) }));
    const flows = restricted
      .filter((fc) => isBotCommandAllowed(fc, String(chatId), { admin: access?.flowAdmin === true }))
      .map(toMenu);
    const isAdmin = access?.admin === true;
    const manages = access?.flowAdmin === true;
    if (builtins.length === 0 && flows.length === 0 && !isAdmin && !manages) return null;
    return [...head, ...(isAdmin ? admin : []), ...(manages ? manage : []), ...common, ...builtins, ...openFlows, ...flows];
  };
  await syncChatMenus(bot, restricted, ownMenu, menuOptions);
}

function telegramChatId(id: string): number | null {
  if (!/^\d+$/.test(id)) return null;
  const chatId = Number(id);
  return Number.isSafeInteger(chatId) ? chatId : null;
}

async function syncChatMenus(
  bot: Bot<TelegramContext>,
  restricted: readonly MenuFlowCommand[],
  ownMenu: (chatId: number) => MenuEntry[] | null,
  options: CommandMenuOptions,
): Promise<void> {
  const candidates = new Set<number>((options.accounts ?? []).map((entry) => entry.userId));
  for (const fc of restricted) {
    for (const id of normalizeAllowedUserIds(fc.allowedUserIds)) {
      const chatId = telegramChatId(id);
      if (chatId !== null) candidates.add(chatId);
    }
  }
  const failed = (chatId: number, err: unknown): void => {
    options.onLog?.(`[telegram] could not update the command menu of chat ${chatId}: ${err instanceof Error ? err.message : String(err)}`);
  };
  const scoped = new Set<number>();
  for (const chatId of candidates) {
    const menu = ownMenu(chatId);
    if (!menu) continue;
    scoped.add(chatId);
    try {
      await bot.api.setMyCommands(menu, { scope: { type: 'chat', chat_id: chatId } });
      chatScopedMenus.add(chatId);
      unopenedChats.delete(chatId);
    } catch (err: unknown) {
      if (classifySendFailure(err) !== 'not_found') {
        failed(chatId, err);
      } else if (!unopenedChats.has(chatId)) {
        unopenedChats.add(chatId);
        options.onLog?.(`[telegram] user ${chatId} has not opened a private chat with the bot yet; its command menu is set when it does`);
      }
    }
  }
  const stale = new Set<number>([...chatScopedMenus, ...(options.pairedUserIds ?? [])]);
  for (const chatId of stale) {
    if (scoped.has(chatId)) continue;
    unopenedChats.delete(chatId);
    try {
      await bot.api.deleteMyCommands({ scope: { type: 'chat', chat_id: chatId } });
      chatScopedMenus.delete(chatId);
    } catch (err: unknown) {
      if (classifySendFailure(err) === 'not_found') chatScopedMenus.delete(chatId);
      else failed(chatId, err);
    }
  }
}

export function clampDescription(raw: string): string {
  const text = raw.trim();
  if (text.length < 3) return `AI: ${text}`;
  return wholeCharsWithin(text, 256);
}
