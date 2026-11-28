import { t } from '../i18n';
import { BUILTIN_NEW_COMMAND } from '../../shared/types';
import { listProviderCommands } from '../botChat/commands';
import { accessOf, isProviderChatAllowed } from './commandHandlers';
import type { TelegramCommandOptions, TelegramContext } from './commandHandlers';
import { handlePairingRequest, isUnpairedPrivate } from './pairingRequest';

/*
 * `/help` on Telegram, as LINE, Discord and Slack answer it (`bot.chat.help`). The list is filtered
 * to what this account may run, as every other command list is: listing a command someone is not
 * allowed to run only invites them to try it.
 */

/** The admin commands (`isAdminUser`) and the managers' (`isFlowAdmin`), as the "/" menu has them. */
const ADMIN_COMMANDS = ['status', 'restart'] as const;
const MANAGER_COMMANDS = ['groups', 'users', 'invite'] as const;

/** The commands one account may run, filtered as its private chat's "/" menu is. */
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
      if (await access.mayRunFlowCommand(fc, id, id)) flows.push(`/${fc.command}`);
    }
  }
  return [
    listProviderCommands(options.getProviderCommands()),
    `/${BUILTIN_NEW_COMMAND}`,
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
