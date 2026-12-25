import { t } from '../i18n';
import { accountActorOf, applyAccountPress } from '../botPermissions/accountAdminPlan';
import type { AccountWrites } from '../botPermissions/accountAdminPlan';
import { accountCardView, accountListView, parseAccountAdminCallback, unpairConfirmView } from './accountAdminViews';
import { answerPress } from './callbackRouter';
import type { AccountCardEnv, ManagedAccount } from './accountAdminViews';
import type { GroupAdminView } from './groupAdmin';
import type { PairingUserProfile } from './dmPolicy';
import type { TelegramCommandOptions, TelegramContext } from './commandHandlers';

export interface AccountAdminDeps extends AccountWrites {
  listAccounts: () => Promise<ManagedAccount[]>;
  getAccount: (userId: string) => Promise<ManagedAccount | null>;
  getManagerIds: () => Promise<number[]>;
  noteRequest: (profile: PairingUserProfile) => Promise<boolean>;
}

export type AccountAdminOptions = Pick<
  TelegramCommandOptions,
  'getStrings' | 'isPairedUser' | 'isFlowAdmin' | 'onLog' | 'accountAdmin'
>;

export async function isAccountManager(ctx: TelegramContext, options: Pick<TelegramCommandOptions, 'isPairedUser' | 'isFlowAdmin'>): Promise<boolean> {
  const from = ctx.from;
  const chat = ctx.chat;
  if (!from || chat?.type !== 'private' || chat.id !== from.id || !options.isPairedUser(from.id)) return false;
  return (await options.isFlowAdmin?.(from.id, chat.id)) === true;
}

export async function managerCommandGate(ctx: TelegramContext, options: Pick<TelegramCommandOptions, 'getStrings' | 'isPairedUser' | 'isFlowAdmin'>): Promise<boolean> {
  const s = options.getStrings();
  if (!ctx.from || !options.isPairedUser(ctx.from.id)) {
    await ctx.reply(t(s, 'telegram.cmd.accessDenied'));
    return false;
  }
  if (ctx.chat?.type !== 'private') {
    await ctx.reply(t(s, 'telegram.cmd.adminPrivateOnly'));
    return false;
  }
  if (!(await isAccountManager(ctx, options))) {
    await ctx.reply(t(s, 'telegram.cmd.adminOnly'));
    return false;
  }
  return true;
}

export async function actorEnv(actorId: number, deps: AccountAdminDeps, strings: Record<string, string>): Promise<AccountCardEnv> {
  return { strings, actor: await accountActorOf(String(actorId), deps.getAccount), isConnectorOn: deps.isConnectorOn };
}

export async function handleUsersCommand(ctx: TelegramContext, options: AccountAdminOptions): Promise<void> {
  if (!(await managerCommandGate(ctx, options))) return;
  const deps = options.accountAdmin;
  if (!deps) return;
  const view = accountListView(await deps.listAccounts(), options.getStrings());
  await ctx.reply(view.text, { reply_markup: view.keyboard });
}

async function showInPlace(ctx: TelegramContext, view: GroupAdminView, options: AccountAdminOptions): Promise<void> {
  try {
    await ctx.editMessageText(view.text, { reply_markup: view.keyboard });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (!message.includes('message is not modified')) options.onLog(`[telegram] could not update an account card: ${message}`);
  }
}

export async function handleAccountAdminCallback(ctx: TelegramContext, options: AccountAdminOptions): Promise<boolean> {
  const action = parseAccountAdminCallback(ctx.callbackQuery?.data);
  if (!action) return false;
  const s = options.getStrings();
  const deps = options.accountAdmin;
  if (!deps || !ctx.from || !(await isAccountManager(ctx, options))) {
    await ctx.answerCallbackQuery({ text: t(s, 'telegram.cmd.adminOnly'), show_alert: true });
    return true;
  }
  if (action.op === 'list') {
    await answerPress(ctx, options.onLog);
    await showInPlace(ctx, accountListView(await deps.listAccounts(), s), options);
    return true;
  }
  const env = await actorEnv(ctx.from.id, deps, s);
  const target = await deps.getAccount(action.userId);
  if (!target) {
    await answerPress(ctx, options.onLog, { text: t(s, 'telegram.users.toast.gone'), show_alert: true });
    await showInPlace(ctx, accountListView(await deps.listAccounts(), s), options);
    return true;
  }
  const outcome = await applyAccountPress(action, target, env.actor, deps, (message) => options.onLog(`[telegram] ${message}`));
  await answerPress(ctx, options.onLog, outcome.toast ? { text: t(s, outcome.toast), ...(outcome.alert ? { show_alert: true } : {}) } : undefined);
  if (outcome.view === 'list') {
    await showInPlace(ctx, accountListView(await deps.listAccounts(), s), options);
    return true;
  }
  const fresh = (await deps.getAccount(target.id)) ?? target;
  await showInPlace(ctx, outcome.view === 'confirm' ? unpairConfirmView(fresh, s) : accountCardView(fresh, env), options);
  return true;
}

export async function offerPairingRequest(
  send: (chatId: number, view: GroupAdminView) => Promise<unknown>,
  account: ManagedAccount,
  managerIds: readonly number[],
  cardEnvFor: (managerId: number) => Promise<AccountCardEnv>,
  onLog: (message: string) => void,
): Promise<number> {
  let sent = 0;
  for (const managerId of managerIds) {
    try {
      await send(managerId, accountCardView(account, await cardEnvFor(managerId)));
      sent += 1;
    } catch (err: unknown) {
      onLog(`[telegram] could not tell manager ${managerId} about ${account.id}'s request: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return sent;
}
