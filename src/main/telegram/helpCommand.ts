import { t } from '../i18n';
import { BOT_OWN_COMMANDS, BUILTIN_NEW_COMMAND, BUILTIN_STOP_COMMAND } from '../../shared/types';
import { listProviderCommands } from '../botChat/commands';
import { accessOf, isProviderChatAllowed } from './commandHandlers';
import type { TelegramCommandOptions, TelegramContext } from './commandHandlers';
import { handlePairingRequest, isUnpairedPrivate } from './pairingRequest';

const ADMIN_COMMANDS = ['status', 'restart'] as const;
const MANAGER_COMMANDS = ['groups', 'users', 'invite'] as const;

export async function telegramCommandList(options: TelegramCommandOptions, userId: number): Promise<string> {
  const access = accessOf(options);
  const id = String(userId);
  const builtins: string[] = [];
  for (const bc of options.getBuiltinCommands()) {
    if (await access.mayUseBuiltin(bc.key, id, id)) builtins.push(`/${bc.command}`);
  }
  const admin = options.isAdminUser(userId) ? ADMIN_COMMANDS.map((name) => `/${name}`) : [];
  const manage = (await options.isFlowAdmin?.(userId, userId)) === true ? MANAGER_COMMANDS.map((name) => `/${name}`) : [];
  const flows: string[] = [];
  if (options.onFlowCommand) {
    for (const fc of options.getFlowCommands?.() ?? []) {
      if (BOT_OWN_COMMANDS.includes(fc.command)) continue;
      if (await access.mayRunFlowCommand(fc, id, id)) flows.push(`/${fc.command}`);
    }
  }
  return [
    listProviderCommands(options.getProviderCommands()),
    `/${BUILTIN_NEW_COMMAND}`,
    `/${BUILTIN_STOP_COMMAND}`,
    ...(options.imageToolsEnabled?.() !== false ? ['/image', '/compress', '/resize', '/convert'] : []),
    ...builtins,
    ...admin,
    ...manage,
    ...flows,
  ]
    .filter(Boolean)
    .join('  ');
}

export async function handleHelpCommand(ctx: TelegramContext, options: TelegramCommandOptions): Promise<void> {
  if (isUnpairedPrivate(ctx, options)) {
    await handlePairingRequest(ctx, options);
    return;
  }
  if (!isProviderChatAllowed(ctx, options)) {
    await ctx.reply(t(options.getStrings(), 'telegram.cmd.providerPrivateOnly'));
    return;
  }
  if (!ctx.from || !ctx.chat) return;
  if (!options.isPairedUser(ctx.from.id)) {
    await ctx.reply(t(options.getStrings(), 'telegram.cmd.accessDenied'));
    return;
  }
  await ctx.reply(t(options.getStrings(), 'bot.chat.help', { commands: await telegramCommandList(options, ctx.from.id) }));
}
